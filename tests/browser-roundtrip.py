"""Real Chromium smoke test for the Stackform project-file workflow."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import struct
from threading import Thread
from tempfile import TemporaryDirectory
import zlib

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
W, H, COUNT = 13, 9, 4


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def fixture():
    """A non-square strip with a different marker, clear pixels and soft alpha per slice."""
    colors = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0)]
    layers = [bytearray(W * H * 4) for _ in colors]
    for z, (layer, color) in enumerate(zip(layers, colors)):
        at = (z * W + z + 1) * 4
        layer[at:at + 8] = bytes((*color, 255, *color, 128))
    # PNG scanlines put each layer to the right of its predecessor.
    scanlines = b"".join(
        b"\x00" + b"".join(bytes(layer[y * W * 4:(y + 1) * W * 4]) for layer in layers)
        for y in range(H)
    )

    def chunk(kind, payload):
        return (struct.pack(">I", len(payload)) + kind + payload
                + struct.pack(">I", zlib.crc32(kind + payload)))

    png = (b"\x89PNG\r\n\x1a\n"
           + chunk(b"IHDR", struct.pack(">IIBBBBB", W * COUNT, H, 8, 6, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(scanlines)) + chunk(b"IEND", b""))
    return png, [list(layer) for layer in layers]


def snapshot(page):
    return page.evaluate("""() => {
      const { width, height, layers } = window.Stackform.project;
      return { width, height, layers: layers.map(layer => Array.from(layer)) };
    }""")


def assert_art(page, layers):
    got = snapshot(page)
    assert (got["width"], got["height"]) == (W, H)
    assert len(got["layers"]) == COUNT, "Layer count changed"
    for z, (actual, expected) in enumerate(zip(got["layers"], layers)):
        assert actual == expected, f"RGBA values changed in layer {z}"


def input_file(page, name, mime, data):
    page.locator("#fileInput").set_input_files(
        {"name": name, "mimeType": mime, "buffer": data}
    )


def import_png(page, name, data):
    input_file(page, name, "image/png", data)
    dialog = page.locator("#importDialog")
    expect(dialog).to_be_visible()
    page.locator("#importCount").fill(str(COUNT))
    expect(page.locator("#importRemoveBg")).not_to_be_checked()
    page.locator("#importConfirmBtn").click()
    return dialog


def confirm_replace(page, accept):
    confirm = page.locator("#confirmDialog")
    expect(confirm).to_be_visible()
    page.locator("#confirmOkBtn" if accept else "#confirmCancelBtn").click()
    expect(confirm).to_be_hidden()


def download(page, button):
    with page.expect_download() as info:
        button.click()
    return info.value.path().read_bytes()


def check_animation(page, base_layers):
    timeline_state = lambda: page.evaluate("Stackform.getState().animation")
    frame = lambda number: page.get_by_role("button", name=f"Edit frame {number}")
    expect(frame(1)).to_be_visible()
    expect(page.locator("#framePlay")).to_be_disabled()
    hint = page.locator("#frameHint")
    expect(hint).to_be_visible()
    expect(hint).to_contain_text("Duplicate the current pose")
    page.locator("#frameDuplicate").click()
    expect(hint).to_be_hidden()
    expect(frame(2)).to_have_attribute("aria-pressed", "true")
    assert_art(page, base_layers)

    if page.locator("#mobilePaintBtn").is_visible():
        page.locator("#mobilePaintBtn").click()
    painter = page.locator("#paintCanvas")
    assert painter.bounding_box()
    box = painter.bounding_box()
    page.mouse.click(box["x"] + box["width"] * 11.5 / W,
                     box["y"] + box["height"] * 7.5 / H)
    altered = snapshot(page)["layers"]
    assert altered != base_layers, "The duplicate was not edited"
    frame(2).focus()
    frame(2).press("ArrowLeft")
    expect(frame(1)).to_be_focused()
    expect(frame(1)).to_have_attribute("aria-pressed", "true")
    assert_art(page, base_layers)
    frame(1).press("ArrowLeft")
    expect(frame(1)).to_be_focused()
    frame(1).press("End")
    expect(frame(2)).to_be_focused()
    assert_art(page, altered)
    frame(2).press("Home")
    expect(frame(1)).to_be_focused()
    frame(1).press("ArrowRight")
    expect(frame(2)).to_be_focused()
    expect(frame(2)).to_have_attribute("aria-pressed", "true")
    assert_art(page, altered)
    page.locator("#undoBtn").click()
    assert_art(page, base_layers)
    page.locator("#redoBtn").click()
    assert_art(page, altered)

    # Reordering moves the live pose and keeps its pixel undo history.
    earlier = page.get_by_role("button", name="Move current frame earlier")
    later = page.get_by_role("button", name="Move current frame later")
    expect(later).to_be_disabled()
    earlier.focus()
    earlier.press("Enter")
    expect(frame(1)).to_be_focused()
    expect(frame(1)).to_have_attribute("aria-pressed", "true")
    expect(earlier).to_be_disabled()
    assert_art(page, altered)
    page.locator("#undoBtn").click()
    assert_art(page, base_layers)
    page.locator("#redoBtn").click()
    assert_art(page, altered)
    frame(2).click()
    assert_art(page, base_layers)

    page.locator("#exportBtn").click()
    reordered = download(page, page.locator('[data-export="json"]'))
    input_file(page, "reordered.stack.json", "application/json", reordered)
    confirm_replace(page, accept=True)
    expect(frame(2)).to_have_attribute("aria-pressed", "true")
    frame(1).click()
    assert_art(page, altered)
    later.click()
    expect(later).to_be_disabled()
    expect(frame(2)).to_have_attribute("aria-pressed", "true")
    assert_art(page, altered)

    # Confirm the stage shows the pixels from the playing frame, not only a changing frame number.
    if page.locator("#mobilePreviewBtn").is_visible():
        page.locator("#mobilePreviewBtn").click()
    grab = "() => document.querySelector('#previewCanvas').toDataURL()"
    edited_preview = page.evaluate(grab)
    frame(1).click()
    page.wait_for_function(f"(other) => ({grab})() !== other", arg=edited_preview)
    first_preview = page.evaluate(grab)
    frame(2).click()
    page.wait_for_function(f"(first) => ({grab})() !== first", arg=first_preview)

    fps = page.locator("#frameFps")
    fps.fill("5")
    fps.press("Tab")
    page.locator("#framePlay").click()
    expect(page.locator("#framePlay")).to_have_text("Stop")
    page.wait_for_function(
        f"(first) => Stackform.getState().animation.previewIndex === 0 && ({grab})() === first",
        arg=first_preview,
    )
    assert timeline_state()["selected"] == 1
    assert_art(page, altered)

    # Commit a new speed as the non-selected pose starts. The next tick
    # must keep that pose rather than jumping back to the edit selection.
    preview_after_speed_change = page.evaluate("""() => new Promise((resolve) => {
      let previous = Stackform.getState().animation.previewIndex;
      function waitForPose() {
        const current = Stackform.getState().animation.previewIndex;
        if (previous === 1 && current === 0) {
          const input = document.querySelector("#frameFps");
          input.value = "1";
          input.dispatchEvent(new Event("change", { bubbles: true }));
          requestAnimationFrame(() => resolve(Stackform.getState().animation.previewIndex));
          return;
        }
        previous = current;
        requestAnimationFrame(waitForPose);
      }
      requestAnimationFrame(waitForPose);
      // Bound the test even if playback stops or never advances.
      setTimeout(() => resolve(-1), 2500);
    })""")
    assert preview_after_speed_change == 0, "Changing FPS restarted playback at the edit pose"
    expect(fps).to_have_value("1")
    frame(2).press("Enter")
    fps.fill("5")
    fps.press("Tab")
    expect(page.locator("#framePlay")).to_have_text("Play")
    expect(frame(2)).to_have_attribute("aria-pressed", "true")
    assert timeline_state()["previewIndex"] is None
    assert_art(page, altered)

    page.locator("#framePlay").click()
    expect(page.locator("#framePlay")).to_have_text("Stop")
    earlier.click()
    expect(page.locator("#framePlay")).to_have_text("Play")
    assert timeline_state()["previewIndex"] is None
    expect(frame(1)).to_have_attribute("aria-pressed", "true")
    assert_art(page, altered)
    later.click()

    page.locator("#frameAdd").click()
    expect(frame(3)).to_have_attribute("aria-pressed", "true")
    assert not any(any(layer) for layer in snapshot(page)["layers"])
    page.locator("#frameDelete").click()
    confirm_replace(page, accept=False)
    expect(frame(3)).to_be_visible()
    page.locator("#frameDelete").click()
    confirm_replace(page, accept=True)
    expect(frame(3)).to_have_count(0)
    assert_art(page, altered)

    page.locator("#exportBtn").click()
    blob = download(page, page.locator('[data-export="json"]'))
    project = json.loads(blob)
    assert project["version"] == 1
    assert project["animation"]["selected"] == 1
    assert project["animation"]["fps"] == 5
    assert project["animation"]["frames"][1] is None
    invalid = {**project, "animation": {**project["animation"], "frames": [None, None]}}
    input_file(page, "bad-clip.stack.json", "application/json", json.dumps(invalid).encode())
    expect(page.get_by_text("Could not import that project file.", exact=True).last).to_be_visible()
    assert_art(page, altered)
    input_file(page, "clip.stack.json", "application/json", blob)
    confirm_replace(page, accept=True)
    expect(frame(2)).to_have_attribute("aria-pressed", "true")
    expect(fps).to_have_value("5")
    assert_art(page, altered)

    expect(page.locator("#saveStateText")).to_contain_text("Saved")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_function("window.Stackform?.project != null")
    expect(frame(2)).to_have_attribute("aria-pressed", "true")
    expect(fps).to_have_value("5")
    assert timeline_state()["previewIndex"] is None
    frame(1).click()
    assert_art(page, base_layers)
    frame(2).click()
    assert_art(page, altered)

    # Keep the debounce timer pending, then use a real reload. Restoring
    # the newest edit must rely on the page lifecycle flush, not a sleep.
    save_status = page.locator("#saveStateText")
    expect(save_status).to_contain_text("Saved")
    page.evaluate("""() => {
      const set = window.setTimeout.bind(window);
      window.setTimeout = (callback, delay, ...args) =>
        set(callback, delay === 800 ? 60000 : delay, ...args);
    }""")
    earlier.click()
    fps.fill("9")
    fps.press("Tab")
    expect(save_status).to_have_text("Unsaved changes")
    saved = page.evaluate("JSON.parse(localStorage.getItem('stackform.draft.v1')).animation")
    assert (saved["selected"], saved["fps"]) == (1, 5), "Debounce had already saved the edit"
    page.reload(wait_until="domcontentloaded")
    page.wait_for_function("window.Stackform?.project != null")
    expect(frame(1)).to_have_attribute("aria-pressed", "true")
    expect(fps).to_have_value("9")
    assert_art(page, altered)
    frame(2).click()
    assert_art(page, base_layers)
    frame(1).click()
    assert_art(page, altered)

    # A paint stroke must return the stage to the edit pose without switching
    # selection or touching another pose. Colour sampling is not a paint stroke.
    page.locator("#framePlay").click()
    if page.locator("#mobilePaintBtn").is_visible():
        page.locator("#mobilePaintBtn").click()
    expect(page.locator("#framePlay")).to_have_text("Stop")
    origin = painter.bounding_box()
    assert origin is not None
    x = origin["x"] + origin["width"] * 11.5 / W
    y = origin["y"] + origin["height"] * 7.5 / H
    page.keyboard.down("Alt")
    page.mouse.click(x, y)
    page.keyboard.up("Alt")
    expect(page.locator("#framePlay")).to_have_text("Stop")
    assert_art(page, altered)
    page.mouse.click(origin["x"] + origin["width"] * 7.5 / W,
                     origin["y"] + origin["height"] * 5.5 / H)
    expect(page.locator("#framePlay")).to_have_text("Play")
    expect(frame(1)).to_have_attribute("aria-pressed", "true")
    assert timeline_state()["previewIndex"] is None
    assert snapshot(page)["layers"] != altered
    frame(2).click()
    assert_art(page, base_layers)
    frame(1).click()
    page.locator("#undoBtn").click()
    assert_art(page, altered)


    # Arrow keys also edit the paint slice, so playback must stop before
    # showing the moved pixels. An orbit key in the stage remains view-only.
    page.locator("#framePlay").click()
    page.locator("#previewCanvas").press("ArrowRight")
    expect(page.locator("#framePlay")).to_have_text("Stop")
    if page.locator("#mobilePaintBtn").is_visible():
        page.locator("#mobilePaintBtn").click()
    painter.press("ArrowRight")
    assert timeline_state()["previewIndex"] is None, "Nudging a slice did not stop playback"
    expect(frame(1)).to_have_attribute("aria-pressed", "true")
    moved = snapshot(page)["layers"]
    assert moved != altered, "The edit pose was not nudged"
    frame(2).click()
    assert_art(page, base_layers)
    frame(1).click()
    assert_art(page, moved)
    page.locator("#undoBtn").click()
    assert_art(page, altered)


    # Structural slice edits and history changes must leave playback too.
    play = page.locator("#framePlay")
    play.click()
    expect(play).to_have_text("Stop")
    if page.locator("#inspectorToggle").is_visible():
        page.locator("#inspectorToggle").click()
    page.locator("#addSliceBtn").click()
    assert timeline_state()["previewIndex"] is None, "Adding a slice did not stop playback"
    if page.locator("#inspectorClose").is_visible():
        page.locator("#inspectorClose").click()
    expect(frame(1)).to_have_attribute("aria-pressed", "true")
    expanded = snapshot(page)["layers"]
    assert len(expanded) == COUNT + 1
    play.click()
    page.locator("#undoBtn").click()
    assert timeline_state()["previewIndex"] is None, "Undo did not stop playback"
    assert_art(page, altered)
    play.click()
    page.locator("#redoBtn").click()
    assert timeline_state()["previewIndex"] is None, "Redo did not stop playback"
    assert snapshot(page)["layers"] == expanded
    frame(2).click()
    assert_art(page, base_layers)
    frame(1).click()
    page.locator("#undoBtn").click()
    assert_art(page, altered)


def check_save_shortcut(page):
    fps = page.locator("#frameFps")
    fps.fill("7")
    with page.expect_download(timeout=5000) as saved:
        fps.press("ControlOrMeta+s")
    assert json.loads(saved.value.path().read_text(encoding="utf-8"))["animation"]["fps"] == 7
    expect(fps).to_be_focused()

    name = page.locator("#projectName")
    if name.is_visible():
        before = name.input_value()
        name.press("End")
        name.press("x")
        with page.expect_download() as saved:
            name.press("ControlOrMeta+s")
        project = json.loads(saved.value.path().read_text(encoding="utf-8"))
        assert project["name"] == before + "x", "Save should include the name before leaving the field"
        name.press("ControlOrMeta+z")
        expect(name).to_have_value(before)


# Capture the actual stack blit before it is scaled onto a decorative stage.
# Comparing that raster avoids font, background, floor and viewport differences.
CAPTURE_STACK = """selector => {
  const ctx = document.querySelector(selector).getContext('2d');
  const drawImage = ctx.drawImage;
  ctx.drawImage = function (source, ...args) {
    if (source instanceof HTMLCanvasElement && args.length === 8) {
      const {width, height} = source;
      const rgba = source.getContext('2d').getImageData(0, 0, width, height).data;
      window.stackRaster = {width, height, rgba: Array.from(rgba)};
    }
    return drawImage.call(this, source, ...args);
  };
  window.stopStackCapture = () => { delete ctx.drawImage; delete window.stackRaster; };
}"""


def check_orbit_keyboard(page):
    if page.locator("#mobilePreviewBtn").is_visible():
        page.locator("#mobilePreviewBtn").click()
    canvas = page.locator("#previewCanvas")
    expect(canvas).to_be_visible()
    expect(canvas).to_have_attribute("tabindex", "0")
    view = lambda: page.evaluate("Stackform.getState().view")
    saved = view()
    before = snapshot(page)
    page.evaluate("Stackform.setView({yaw: 0, pitch: 0.98, autoSpin: false})")
    grab = "() => document.querySelector('#previewCanvas').toDataURL()"
    page.wait_for_function("() => document.querySelector('#previewCanvas').width > 1")
    page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
    image = page.evaluate(grab)
    canvas.focus()
    page.keyboard.press("Shift+Tab")
    expect(canvas).not_to_be_focused()
    page.keyboard.press("Tab")
    expect(canvas).to_be_focused()
    assert canvas.evaluate("el => getComputedStyle(el).outlineOffset") == "-4px"
    page.keyboard.press("ArrowRight")
    page.wait_for_function(f"(previous) => ({grab})() !== previous", arg=image)
    assert 0.17 < view()["yaw"] < 0.18
    page.keyboard.press("ArrowLeft")
    assert view()["yaw"] == 0
    page.keyboard.press("ArrowUp")
    assert view()["pitch"] == 1
    page.keyboard.press("ArrowDown")
    assert view()["pitch"] == 0.95
    assert snapshot(page) == before, "Orbit keys must not move the drawn slice"
    page.evaluate("(saved) => Stackform.setView(saved)", saved)


def check_orbit_pointer(page, selector, read_view):
    canvas = page.locator(selector)
    def contact(kind, pointer, x):
        canvas.evaluate("""(canvas, [kind, pointerId, clientX]) => {
          canvas.dispatchEvent(new PointerEvent(kind, {
            bubbles: true, pointerType: 'touch', pointerId, clientX, clientY: 100, button: 0
          }));
        }""", [kind, pointer, x])

    before = read_view()
    contact("pointerdown", 10, 100)
    contact("pointerdown", 11, 200)
    contact("pointermove", 11, 260)
    assert read_view() == before, f"Unrelated pointer moved {selector}"
    contact("pointercancel", 11, 260)
    assert "is-dragging" in canvas.get_attribute("class").split()
    contact("pointermove", 10, 210)
    assert read_view() != before, f"Active pointer did not move {selector}"
    contact("pointercancel", 10, 210)
    assert "is-dragging" not in (canvas.get_attribute("class") or "").split()


def check_exported_viewer(page):
    # The selected pose lives at the top level, and the three poses have unequal depths.
    clip = page.evaluate("""() => {
      const colors = ['#ff0000', '#00ff00', '#0000ff'];
      const poses = [2, 3, 1].map((count, i) => {
        const c = document.createElement('canvas');
        c.width = 7 * count; c.height = 5;
        const ctx = c.getContext('2d');
        ctx.fillStyle = colors[i];
        for (let z = 0; z < count; z++) {
          ctx.fillRect(z * 7 + 2, 1, 3, 3);
          ctx.globalAlpha = 0.5;
          ctx.fillRect(z * 7 + 5, 2, 1, 1);
          ctx.globalAlpha = 1;
          if (z > 0) {
            ctx.fillStyle = '#ffcc00';
            ctx.fillRect(z * 7 + 1, 3, 1, 1);
            ctx.fillStyle = colors[i];
          }
        }
        return { count, activeLayer: 0, sheet: c.toDataURL() };
      });
      return { format: 'stackform', version: 1, name: 'Viewer regression', width: 7, height: 5,
        ...poses[1], animation: { selected: 1, fps: 12, frames: [poses[0], null, poses[2]] } };
    }""")
    input_file(page, "viewer.stack.json", "application/json", json.dumps(clip).encode())
    confirm_replace(page, accept=True)
    pose_rasters = []
    if page.locator("#mobilePreviewBtn").is_visible():
        page.locator("#mobilePreviewBtn").click()
    page.evaluate(CAPTURE_STACK, "#previewCanvas")
    try:
        # Keep the camera fixed across all three poses. The outline is on in the
        # exported viewer, so enable the matching editor setting.
        for number in (1, 2, 3):
            page.get_by_role("button", name=f"Edit frame {number}").click()
            page.evaluate("""() => {
              delete window.stackRaster;
              Stackform.setView({ yaw: -0.51, pitch: 0.81, spread: 1.4,
                                  autoSpin: false, outline: true });
            }""")
            page.wait_for_function("window.stackRaster")
            raster = page.evaluate("window.stackRaster")
            assert 0 in raster["rgba"][3::4] and 255 in raster["rgba"][3::4], number
            pose_rasters.append(raster)
    finally:
        page.evaluate("window.stopStackCapture()")
    page.get_by_role("button", name="Edit frame 2").click()
    before = snapshot(page)
    page.locator("#exportBtn").click()
    saved = json.loads(download(page, page.locator('[data-export="json"]')))
    runtime = page.evaluate("""async project => {
      const {loadStackAnimation, frameAt, sliceRect} = await import('/examples/stack-animation.mjs');
      const clip = await loadStackAnimation(project);
      const canvas = document.createElement('canvas');
      canvas.width = clip.width;
      canvas.height = clip.height;
      const ctx = canvas.getContext('2d');
      const markers = [0, 84, 167, 250].map(time => {
        const pose = frameAt(clip, time);
        ctx.clearRect(0, 0, clip.width, clip.height);
        ctx.drawImage(pose.image, ...sliceRect(clip, pose.count - 1), 0, 0, clip.width, clip.height);
        return [pose.count, [...ctx.getImageData(3, 2, 1, 1).data],
          ctx.getImageData(5, 2, 1, 1).data[3], ctx.getImageData(0, 0, 1, 1).data[3]];
      });
      const {animation, ...still} = project;
      const single = await loadStackAnimation(still);
      let rejected = false;
      try { await loadStackAnimation({...still, count: 1}); }
      catch { rejected = true; }
      return { markers, stillCount: frameAt(single, 12345).count, rejected };
    }""", saved)
    assert runtime == {"markers": [[2, [255, 0, 0, 255], 128, 0],
                                   [3, [0, 255, 0, 255], 128, 0],
                                   [1, [0, 0, 255, 255], 128, 0],
                                   [2, [255, 0, 0, 255], 128, 0]],
                       "stillCount": 3, "rejected": True}
    page.locator("#exportBtn").click()
    exported = download(page, page.locator('[data-export="viewer"]'))
    assert snapshot(page) == before
    expect(page.get_by_role("button", name="Edit frame 2")).to_have_attribute("aria-pressed", "true")

    with TemporaryDirectory() as folder:
        path = Path(folder) / "viewer.html"
        path.write_bytes(exported)
        viewer = page.context.new_page()
        errors = []
        viewer.on("pageerror", lambda error: errors.append(str(error)))
        try:
            viewer.add_init_script("window.requestAnimationFrame = cb => { window.renderAt = cb; };")
            viewer.goto(path.as_uri())
            expect(viewer.locator("#loading")).to_be_hidden()
            expect(viewer.locator("#playBtn")).to_have_text("Play animation")
            expect(viewer.locator("#spinBtn")).to_have_attribute("aria-pressed", "false")
            viewer.evaluate(CAPTURE_STACK, "#viewer")
            draw = """t => {
              renderAt(t);
              const c = document.querySelector('#viewer');
              const rgba = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
              const found = [false, false, false];
              for (let i = 0; i < rgba.length; i += 4) {
                for (let ch = 0; ch < 3; ch++)
                  if (rgba[i + 3] === 255 && rgba[i + ch] === 255 && rgba[i + (ch+1)%3] === 0 && rgba[i + (ch+2)%3] === 0)
                    found[ch] = true;
              }
              return found;
            }"""
            def compare_viewer(at, pose):
                primary = [ch == pose for ch in range(3)]
                assert viewer.evaluate(draw, at) == primary, (at, pose + 1)
                assert viewer.evaluate("window.stackRaster") == pose_rasters[pose], (
                    f"Editor/viewer pixel mismatch for frame {pose + 1} at {at} ms"
                )

            compare_viewer(1000, 0)
            viewer.locator("#playBtn").click()
            for at, pose in [(1000, 0), (1083, 0), (1084, 1),
                             (1167, 2), (1250, 0), (1334, 1)]:
                compare_viewer(at, pose)
            viewer.locator("#playBtn").click()
            compare_viewer(3000, 1)
            check_orbit_pointer(viewer, "#viewer", lambda: viewer.evaluate("""() => {
              renderAt(3020);
              return document.querySelector('#viewer').toDataURL();
            }"""))

            viewer.emulate_media(reduced_motion="no-preference")
            viewer.locator("#spinBtn").click()
            viewer.locator("#playBtn").click()
            expect(viewer.locator("#spinBtn")).to_have_attribute("aria-pressed", "true")
            expect(viewer.locator("#playBtn")).to_have_text("Pause animation")
            viewer.emulate_media(reduced_motion="reduce")
            expect(viewer.locator("#spinBtn")).to_have_attribute("aria-pressed", "false")
            expect(viewer.locator("#playBtn")).to_have_text("Play animation")
            viewer.locator("#playBtn").click()
            expect(viewer.locator("#playBtn")).to_have_text("Pause animation")
            assert not errors, errors
        finally:
            viewer.close()

    spin = page.locator("#spinToggle")
    play = page.locator("#framePlay")
    page.emulate_media(reduced_motion="no-preference")
    spin.click()
    play.click()
    expect(spin).to_have_attribute("aria-pressed", "true")
    expect(play).to_have_text("Stop")
    page.emulate_media(reduced_motion="reduce")
    expect(spin).to_have_attribute("aria-pressed", "false")
    expect(play).to_have_text("Play")
    assert snapshot(page) == before
    play.click()
    expect(play).to_have_text("Stop")
    play.click()
    check_orbit_pointer(page, "#previewCanvas", lambda: page.evaluate("Stackform.getState().view.yaw"))


def check_quota_recovery(page):
    # Simulate the real localStorage quota failure without allocating a huge clip.
    state = page.locator("#saveStateText")
    key = "stackform.draft.v1"
    expect(state).to_contain_text("Saved")
    old_draft = page.evaluate("key => localStorage.getItem(key)", key)
    assert old_draft
    page.evaluate("""key => {
      const original = Storage.prototype.setItem;
      window.restoreDraftStorage = () => { Storage.prototype.setItem = original; };
      Storage.prototype.setItem = function (name, value) {
        if (this === localStorage && name === key)
          throw new DOMException("Test quota reached", "QuotaExceededError");
        return original.call(this, name, value);
      };
    }""", key)

    fps = page.locator("#frameFps")
    fps.fill("11")
    fps.press("Tab")
    panel = page.locator("#draftRecovery")
    expect(panel).to_be_visible()
    expect(state).to_have_text("Local save unavailable")
    assert page.evaluate("key => localStorage.getItem(key)", key) == old_draft
    saved = json.loads(download(page, page.locator("#downloadDraft")))
    assert saved["animation"]["fps"] == 11
    expect(panel).to_be_visible()

    page.evaluate("restoreDraftStorage()")
    fps.fill("13")
    fps.press("Tab")
    expect(state).to_contain_text("Saved")
    expect(panel).to_be_hidden()
    assert json.loads(page.evaluate("key => localStorage.getItem(key)", key))["animation"]["fps"] == 13


def check_unreadable_draft(page):
    key = "stackform.draft.v1"
    raw = "{not-json\n"
    page.evaluate("([key, raw]) => localStorage.setItem(key, raw)", [key, raw])
    stored = lambda: page.evaluate("key => localStorage.getItem(key)", key)
    panel = page.locator("#unreadableRecovery")
    state = page.locator("#saveStateText")
    fps = page.locator("#frameFps")
    page.reload(wait_until="domcontentloaded")
    expect(panel).to_be_visible()
    expect(state).to_have_text("Autosave paused")
    assert stored() == raw
    assert download(page, page.locator("#downloadUnreadableDraft")) == raw.encode()
    fps.fill("17")
    fps.press("Tab")
    page.locator("#replaceUnreadableDraft").click()
    confirm_replace(page, accept=False)
    assert stored() == raw
    page.reload(wait_until="domcontentloaded")
    expect(panel).to_be_visible()
    assert stored() == raw

    fps.fill("19")
    fps.press("Tab")
    page.locator("#replaceUnreadableDraft").click()
    confirm_replace(page, accept=True)
    expect(panel).to_be_hidden()
    expect(state).to_contain_text("Saved")
    assert json.loads(stored())["animation"]["fps"] == 19


def check_sample_animation(page):
    sample = ROOT / "examples" / "signal-beacon.stack.json"
    page.locator("#fileInput").set_input_files(sample)
    confirm_replace(page, accept=True)
    expect(page.get_by_role("button", name="Edit frame 6")).to_be_visible()
    expect(page.locator("#frameFps")).to_have_value("6")
    page.locator("#exportBtn").click()
    exported_ss = download(page, page.locator('[data-export="ss"]'))
    assert exported_ss == (ROOT / "examples" / "signal-beacon.ss").read_bytes()
    first = snapshot(page)
    page.get_by_role("button", name="Edit frame 4").click()
    assert snapshot(page)["layers"] != first["layers"]
    page.locator("#framePlay").click()
    expect(page.locator("#framePlay")).to_have_text("Stop")
    page.locator("#framePlay").click()

    expect(page.locator("#saveStateText")).to_contain_text("Saved")
    draft = page.evaluate("localStorage.getItem('stackform.draft.v1')")
    assert draft
    preview = page.context.new_page()
    try:
        preview.add_init_script("""if (location.pathname.endsWith("/signal-beacon.html")) {\n            window.requestAnimationFrame = cb => { window.renderAt = cb; };\n        }""")
        preview.goto(page.url.rsplit("/", 1)[0] + "/examples/signal-beacon.html")
        expect(preview.locator("h1")).to_have_text("Signal Beacon")
        expect(preview.locator("#loading")).to_be_hidden()
        render = "t => { renderAt(t); return document.querySelector('#viewer').toDataURL(); }"
        still = preview.evaluate(render, 1000)
        expect(preview.locator("#playBtn")).to_have_text("Play animation")
        preview.locator("#playBtn").click()
        assert preview.evaluate(render, 1000) == still
        assert preview.evaluate(render, 1500) != still
        assert preview.evaluate(render, 2000) == still
        downloaded = download(preview, preview.get_by_role("link", name="Download editable project"))
        assert downloaded == sample.read_bytes()
        preview.get_by_role("link", name="Open editor").click()
        preview.wait_for_function("window.Stackform?.project != null")
        assert preview.url == page.url
        assert preview.evaluate("localStorage.getItem('stackform.draft.v1')") == draft
    finally:
        preview.close()


def check_ss(page):
    # Editor export derives geometry from the current project, not an external hint.
    project = snapshot(page)
    view = page.evaluate("Stackform.getState().view")
    page.locator("#exportBtn").click()
    native = download(page, page.locator('[data-export="ss"]'))
    header = struct.unpack_from("<4sHHIIIf4f", native)
    assert header[:3] == (b"SSFT", 1, 1)
    assert header[3:5] == (project["width"], project["height"])
    assert abs(header[6] - view["spread"]) < 1e-6
    assert header[7:] == (project["width"] / 2, project["height"] / 2, 0, 1)

    # Independently authored wire fixture: three differently sized poses with
    # opaque, empty-with-hidden-RGB, and partially transparent pixels.
    texture = bytes((i * 73 + 11) & 255 for i in range(3 * 2 * 6 * 4))
    texture = bytes([31, 62, 93, 0, 17, 34, 51, 128, 255, 0, 88, 255]) + texture[12:]
    wire = (struct.pack("<4sHHIIIf4fI", b"SSFT", 1, 1, 3, 2, 6, 3.25, 1.5, -0.25, 2, 16, 2)
            + struct.pack("<4sIII4sIII", b"FRMS", 76, 20, 20, b"TEXS", 96, 8 + len(texture), len(texture))
            + struct.pack("<IHHIIIHHI", 3, 11, 1, 2, 1, 3, 1, 0, 0) + texture)
    input_file(page, "broken.ss", "application/octet-stream", wire[:-1])
    expect(page.get_by_text("Could not import that SS asset.", exact=True)).to_be_visible()
    assert snapshot(page) == project
    input_file(page, "robot.ss", "application/octet-stream", wire)
    confirm_replace(page, accept=False)
    assert snapshot(page) == project
    input_file(page, "robot.ss", "application/octet-stream", wire)
    confirm_replace(page, accept=True)
    expect(page.locator("#frameFps")).to_have_value("11")
    expect(page.get_by_role("button", name="Edit frame 2")).to_have_attribute("aria-pressed", "true")
    assert snapshot(page) == {"width": 3, "height": 2, "layers": [list(texture[48:72])]}
    page.locator("#exportBtn").click()
    assert download(page, page.locator('[data-export="ss"]')) == wire

    # Editable backups and drafts use a browser PNG path that can change
    # invisible RGB. Compare the binary structure and transform, not texture.
    structure = wire[:-len(texture)]

    def assert_ss_structure(source):
        page.locator("#exportBtn").click()
        result = download(page, page.locator('[data-export="ss"]'))
        assert result[:len(structure)] == structure, f"{source} changed SS metadata"

    page.locator("#exportBtn").click()
    backup = download(page, page.locator('[data-export="json"]'))
    assert json.loads(backup)["ss"] == {
        "layerSpacing": 3.25, "pivot": [1.5, -0.25, 2], "pixelsPerUnit": 16,
    }
    input_file(page, "ss-backup.stack.json", "application/json", backup)
    confirm_replace(page, accept=True)
    assert_ss_structure("Editable backup")

    expect(page.locator("#saveStateText")).to_contain_text("Saved")
    page.reload(wait_until="domcontentloaded")
    page.wait_for_function("window.Stackform?.project != null")
    assert_ss_structure("Restored draft")


def check_context(browser, url, label, options):
    context = browser.new_context(reduced_motion="reduce", accept_downloads=True, **options)
    try:
        # Normal offline fallback is sufficient; the test needs no remote fonts.
        context.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        context.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(8000)
        page.goto(url, wait_until="domcontentloaded")
        page.wait_for_function("window.Stackform?.project != null")
        png, layers = fixture()
        expect(import_png(page, "rectangular.png", png)).to_be_hidden()
        assert_art(page, layers)

        # The first export is compared with the original after a rejected and an approved reimport.
        page.locator("#exportBtn").click()
        exported = download(page, page.locator('[data-export="png"]'))
        expect(import_png(page, "exported.png", exported)).to_be_visible()
        confirm_replace(page, accept=False)
        expect(page.locator("#importDialog")).to_be_visible()
        expect(page.locator("#projectName")).to_have_value("Rectangular")
        assert_art(page, layers)
        page.locator("#importConfirmBtn").click()
        confirm_replace(page, accept=True)
        expect(page.locator("#importDialog")).to_be_hidden()
        expect(page.locator("#projectName")).to_have_value("Exported")
        assert_art(page, layers)

        page.evaluate("Stackform.setView({ pitch: 0.83, spread: 1.6, autoSpin: false })")
        page.locator("#exportBtn").click()
        project_bytes = download(page, page.locator('[data-export="json"]'))
        project = json.loads(project_bytes)
        assert (project["format"], project["version"]) == ("stackform", 1)
        assert (project["width"], project["height"], project["count"]) == (W, H, COUNT)

        # A structurally plausible JSON file with the wrong strip dimensions must leave
        # the active project alone. This is an actual decoder/import error, not a stub.
        bad = {**project, "name": "Should not replace", "width": W + 1}
        input_file(page, "bad.stack.json", "application/json", json.dumps(bad).encode())
        expect(page.get_by_text("Could not import that project file.", exact=True)).to_be_visible()
        expect(page.locator("#projectName")).to_have_value("Exported")
        assert_art(page, layers)

        renamed = {**project, "name": "Roundtrip project"}
        input_file(page, "roundtrip.stack.json", "application/json", json.dumps(renamed).encode())
        confirm_replace(page, accept=True)
        expect(page.locator("#projectName")).to_have_value("Roundtrip project")
        assert_art(page, layers)
        view = page.evaluate("Stackform.getState().view")
        assert view["pitch"] == 0.83 and view["spread"] == 1.6
        # Move the tab through a reload after the actual autosave commits.
        expect(page.locator("#saveStateText")).to_contain_text("Saved")
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("window.Stackform?.project != null")
        expect(page.locator("#projectName")).to_have_value("Roundtrip project")
        assert_art(page, layers)
        check_animation(page, layers)
        check_save_shortcut(page)
        check_orbit_keyboard(page)
        check_exported_viewer(page)
        check_quota_recovery(page)
        check_sample_animation(page)
        check_ss(page)
        check_unreadable_draft(page)
        assert not errors, errors
        print(f"PASS {label}: PNG, JSON, draft restore, animation editing/playback, and keyboard save", flush=True)
    finally:
        context.close()


def check_touch_cancel(browser, url, device):
    # CDP generates native Chromium touch pointer sequences in the emulated phone.
    with browser.new_context(reduced_motion="reduce", accept_downloads=True, **device) as context:
        context.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        context.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        page = context.new_page()
        page.set_default_timeout(8000)
        page.goto(url, wait_until="domcontentloaded")
        page.wait_for_function("window.Stackform?.project != null")
        png, layers = fixture()
        expect(import_png(page, "touch.png", png)).to_be_hidden()
        page.locator("#frameDuplicate").click()
        page.locator("#mobilePaintBtn").click()
        expect(page.locator("#saveStateText")).to_contain_text("Saved")

        canvas = page.locator("#paintCanvas")
        undo = page.locator("#undoBtn")
        frame = lambda number: page.get_by_role("button", name=f"Edit frame {number}")
        expect(undo).to_be_disabled()
        cdp = context.new_cdp_session(page)

        def point(x, y, identifier=0):
            canvas.scroll_into_view_if_needed()
            box = canvas.bounding_box()
            assert box
            return {"x": box["x"] + box["width"] * (x + .5) / W,
                    "y": box["y"] + box["height"] * (y + .5) / H, "id": identifier}

        def touch(kind, *points):
            cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": list(points)})

        canvas.evaluate("""canvas => {
          canvas.addEventListener('pointerdown', e => { window.paintPointerId = e.pointerId; }, {once: true});
          window.paintCancels = [];
          canvas.addEventListener('pointercancel', e => {
            if (e.isTrusted) window.paintCancels.push(e.pointerId);
          });
        }""")
        start, end = point(2, 6), point(6, 6)
        touch("touchStart", start)
        touch("touchMove", end)
        painted = snapshot(page)["layers"]
        assert painted != layers, "Touchmove did not paint"
        status = canvas.evaluate("""canvas => {
          canvas.dispatchEvent(new PointerEvent('pointercancel', {
            bubbles: true, pointerType: 'touch', pointerId: window.paintPointerId + 100
          }));
          return document.querySelector('#saveStateText').textContent;
        }""")
        assert status.startswith("Saved"), "A different pointer finalized the active stroke"
        # A second contact must not paint or replace the active stroke.
        touch("touchStart", end, point(10, 4, 1))
        assert_art(page, painted)
        touch("touchCancel")
        assert page.evaluate("window.paintCancels.includes(window.paintPointerId)")
        expect(page.locator("#saveStateText")).to_contain_text("Unsaved changes")
        assert_art(page, painted)
        frame(1).click()
        assert_art(page, layers)
        frame(2).click()
        assert_art(page, painted)
        undo.click()
        assert_art(page, layers)
        expect(undo).to_be_disabled()

        # In-progress geometry is only a preview; cancellation must not commit it.
        page.locator('[data-tool="rect"]').first.click()
        touch("touchStart", point(3, 5))
        touch("touchMove", point(7, 7))
        touch("touchCancel")
        assert_art(page, layers)
        expect(undo).to_be_disabled()

        page.locator('[data-tool="pencil"]').first.click()
        touch("touchStart", point(10, 7))
        touch("touchEnd")
        after = snapshot(page)["layers"]
        assert after != layers
        page.locator("#overflowBtn").click()
        data = download(page, page.locator('[data-overflow="save"]'))
        input_file(page, "touch-reopened.stack.json", "application/json", data)
        confirm_replace(page, accept=True)
        expect(frame(2)).to_have_attribute("aria-pressed", "true")
        assert_art(page, after)
        frame(1).click()
        assert_art(page, layers)
        print("PASS Pixel 7 emulation: interrupted touch strokes, one-step undo and Save/reopen", flush=True)


def check_cross_tab_draft(browser, url, label, options):
    key = "stackform.draft.v1"
    with browser.new_context(accept_downloads=True, **options) as context:
        older = context.new_page()
        older.goto(url, wait_until="domcontentloaded")
        expect(older.locator("#saveStateText")).to_contain_text("Saved")
        newer = context.new_page()
        newer.goto(url, wait_until="domcontentloaded")
        expect(newer.locator("#saveStateText")).to_have_text("Draft restored")

        def change_fps(page, value):
            fps = page.locator("#frameFps")
            fps.fill(str(value))
            fps.press("Tab")

        def stored(page):
            return page.evaluate("key => localStorage.getItem(key)", key)

        change_fps(newer, 13)
        expect(newer.locator("#saveStateText")).to_contain_text("Saved")
        newer_draft = stored(newer)
        assert json.loads(newer_draft)["animation"]["fps"] == 13

        change_fps(older, 11)
        expect(older.locator("#saveStateText")).to_have_text("Local draft changed")
        expect(older.locator("#draftRecovery")).to_be_visible()
        assert stored(newer) == newer_draft, "A stale tab overwrote the saved draft"
        backup = json.loads(download(older, older.locator("#downloadDraft")))
        assert backup["animation"]["fps"] == 11

        change_fps(older, 17)
        older.reload(wait_until="domcontentloaded")
        expect(older.locator("#saveStateText")).to_have_text("Draft restored")
        expect(older.locator("#frameFps")).to_have_value("13")
        assert stored(older) == newer_draft, "A stale lifecycle save overwrote the saved draft"
        expect(older.locator("#draftRecovery")).to_be_hidden()

        change_fps(older, 19)
        expect(older.locator("#saveStateText")).to_contain_text("Saved")
        assert json.loads(stored(older))["animation"]["fps"] == 19
        print(f"PASS {label}: stale tabs preserve the newer draft and can export their own edits", flush=True)


def check_ss_canvas_example(browser, url, label, options):
    with browser.new_context(reduced_motion="reduce", **options) as context:
        page = context.new_page()
        fetches = []
        page.on("request", lambda req: fetches.append(req.url) if req.resource_type == "fetch" else None)
        page.goto(url + "examples/ss-canvas.html?fixture=1")
        play = page.locator("#play")
        expect(play).to_be_enabled()
        expect(play).to_have_text("Play")
        expect(page.locator("#status")).to_contain_text("2 poses • 4 FPS")

        # These screen pixels are derived from the fixture's 2×2 footprint,
        # 1.5 spacing, pivot and PPU at the example's fixed world zoom.
        read_pixel = """([x, y]) => Array.from(document.querySelector('#stage')
            .getContext('2d').getImageData(x, y, 1, 1).data)"""
        assert page.evaluate(read_pixel, [120, 186]) == [0, 255, 0, 255], "Saved pose or projected scale changed"
        assert page.evaluate(read_pixel, [119, 186]) == [0, 0, 0, 0], "Unexpected pixel outside the projected slice"
        assert page.evaluate(read_pixel, [128, 160]) == [0, 0, 0, 0], "Hidden RGB was drawn"
        assert page.evaluate(read_pixel, [144, 160]) == [0, 0, 255, 128], "Upper slice or soft alpha changed"

        play.press("Enter")
        color = f"(expected) => ({read_pixel})([128, 186]).join(',') === expected"
        page.wait_for_function(color, arg="255,0,0,255")
        page.wait_for_function(color, arg="0,255,0,255")
        play.press("Enter")
        expect(play).to_have_text("Play")
        assert fetches == [url + "examples/ss-render-check.ss"], "The example fetched an asset sidecar"
        print(f"PASS {label}: Canvas SDK example, saved pose, exact pixels, and playback", flush=True)


def main():
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT))) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(
                    executable_path=os.environ.get("STACKFORM_CHROMIUM")
                )
                try:
                    url = f"http://127.0.0.1:{server.server_port}/"
                    check_context(browser, url, "desktop Chromium", {"viewport": {"width": 1440, "height": 900}})
                    check_context(browser, url, "Pixel 7 emulation", playwright.devices["Pixel 7"])
                    check_touch_cancel(browser, url, playwright.devices["Pixel 7"])
                    check_cross_tab_draft(browser, url, "desktop Chromium", {"viewport": {"width": 1440, "height": 900}})
                    check_cross_tab_draft(browser, url, "Pixel 7 emulation", playwright.devices["Pixel 7"])
                    check_ss_canvas_example(browser, url, "desktop Chromium", {"viewport": {"width": 1440, "height": 900}})
                    check_ss_canvas_example(browser, url, "Pixel 7 emulation", playwright.devices["Pixel 7"])
                finally:
                    browser.close()
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
