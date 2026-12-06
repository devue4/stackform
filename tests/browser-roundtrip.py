"""Real Chromium smoke test for the Stackform project-file workflow."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import struct
from threading import Thread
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
        assert not errors, errors
        print(f"PASS {label}: PNG, JSON, cancelled import, rejected file, and draft restore", flush=True)
    finally:
        context.close()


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
                finally:
                    browser.close()
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
