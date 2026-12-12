# STACKFORM

Make 3D-looking pixel art from flat slices. Paint a cross-section, orbit the result in your browser, then export a transparent sprite strip, a self-contained animated `.ss` asset for your game, or an interactive HTML viewer to share.

**[Open the live editor](https://devue4.github.io/stackform/)** · [Play the animation demo](https://devue4.github.io/stackform/examples/signal-beacon.html) · [Download the sample PNG](https://devue4.github.io/stackform/examples/lumen-cap.png) · [Import into Unity 6](docs/unity-quickstart.md)

## Try it in a minute

1. Open the editor and choose **Samples → Lumen Cap**.
2. Paint a pixel on the selected slice and orbit the **3D Stage** to see the change. On a phone, switch between **Paint slice** and **3D stage**.
3. Use **Export → Slice strip PNG** for the current pose, **Export → Sprite stacking asset (.ss)** for all poses in one engine-ready file, or **Export → Interactive viewer** to share an offline preview. Use **Save** for an editable `.stack.json` backup. [Compare the outputs](#choose-an-output).

[![Workflow demo: paint one layer, orbit the stack, then export a transparent PNG](docs/workflow-preview.gif)](https://devue4.github.io/stackform/)

[Still screenshot](screenshot.png) · [Development roadmap](ROADMAP.md)

## Run it

There is no build step and no package install.

**Recommended**

```bash
python -m http.server 8000
```

Open `http://localhost:8000`.

You can also open `index.html` directly. A local server is recommended so browser storage and file workflows behave consistently. Google Fonts are optional; the interface falls back to system fonts offline.

## How it works

A stack is one horizontal strip of slices, ground slice on the left and roof on the right. Each slice is a top-down cross-section. The 3D stage renders the stack bottom to top with nearest-neighbour sampling, a one-pixel outer ink line, and a camera-locked studio floor.

The renderer follows the sprite-stacking rules used by the bundled skill:

- symmetric pixel-centre sampling for stable rotation;
- bottom-to-top slice passes with vertical lift and camera squash;
- one outline around the finished stack, never around each slice;
- integer-scale nearest-neighbour display;
- a ground grid and contact shadow for spatial context.

## Features

- **Slice painter** — pencil, eraser, flood fill, eyedropper, line, rectangle and ellipse tools, brush sizes, X/Y symmetry, onion skin, pixel grid, layer zoom.
- **Slice stack** — add, duplicate, reorder, delete and clear slices; live thumbnail per layer.
- **Live sprite-stack stage** — drag to orbit, drag vertically to pitch, scroll to zoom, spin toggle, outline toggle, camera-aligned floor and optional minimal grid.
- **Voxel volumes** — add a cube, sphere, cylinder or cone with generated shading, placed on the ground or from the current slice; preserve existing pixels or overwrite.
- **Sample objects** — Lumen Cap, Turbo Finch and Tidal Relic are procedurally built voxel stacks, ready to edit.
- **Import** — drop or choose a horizontal PNG slice strip, auto-detect the slice count, optionally strip a flat near-white background, or open an `.ss` asset or `.stack.json` project.
- **Save and export** — editable `.stack.json`, slice strip PNG, [self-contained `.ss` with JavaScript and Rust SDKs](docs/ss-format.md), and offline interactive HTML with orbit, spin and zoom.
- **Autosave** — the current project is saved locally and restored on your next visit. If an old draft cannot be opened, autosave pauses so you can download it without overwriting it. Use **Save** to back up your new edits.
- **Responsive** — a split desktop workspace collapses into a single-stage phone layout with a drawer inspector.
- **Accessible foundations** — keyboard shortcuts, focus-visible states, labelled controls, reduced-motion support and an anti-aliasing-free pixel display.

## Animate a stack

1. Draw the first pose. Click **Duplicate** in the **Timeline** to copy it, or **+ Frame** to create an empty pose with the same slice dimensions.
2. Pick a numbered frame and edit its slices. Use **Earlier** and **Later** to change the order without changing the pose you’re editing. Moving a frame stops playback and keeps that frame’s recent drawing undo history.
3. Set **FPS** (1–24) and click **Play** to loop on the stage. **Stop** returns to the selected edit frame. A project can contain up to eight frames.
4. Use **Save** to keep every frame and the playback settings in an editable project. To share the animation or use it in a game, [choose an output below](#choose-an-output).

### Try an animation

[Open the interactive preview](https://devue4.github.io/stackform/examples/signal-beacon.html) to play and orbit Signal Beacon without opening the editor. The preview is generated with Stackform’s **Interactive viewer** export.

Download [Signal Beacon (.stack.json)](examples/signal-beacon.stack.json), then open the live editor and use **Import** to select the file. On GitHub, use **Download raw file** if the link opens the file preview. Press **Play** to see a light pulse rise around the beacon. Pick a numbered frame to edit the sprite slices, or choose **Export → Interactive viewer** to share the loop as an offline HTML file.

## Controls

### Mouse / touch

| Action | Control |
| --- | --- |
| Orbit the 3D stage | Drag horizontally |
| Pitch the camera | Drag vertically |
| Zoom the stage | Mouse wheel or header `+` / `−` |
| Paint | Click or drag on the slice canvas |
| Pick a pixel colour | `Alt` + click, or the eyedropper tool |
| Erase quickly | Right-click and drag |
| Constrain a line / shape | Hold `Shift` while dragging |

### Keyboard

| Action | Shortcut |
| --- | --- |
| Pencil / Eraser / Fill / Eyedropper | `B` / `E` / `G` / `I` |
| Line / Rectangle / Ellipse | `L` / `R` / `O` |
| Voxel volume | `V` |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Shift+Z` |
| Brush size | `[` / `]` |
| Previous / next slice | `,` / `.` |
| Mirror X / Mirror Y | `M` / `Shift+M` |
| Nudge current slice | Arrow keys on the focused paint canvas; hold `Shift` to move 5 pixels |
| Orbit / tilt the 3D stage | `Tab` to the stage, then use `←` / `→` to orbit and `↑` / `↓` to tilt |
| Select animation frames | With a timeline frame focused, `←` / `→` selects a neighbour; `Home` / `End` selects the first / last frame |
| Reset camera | `F` |
| Save project file | `Ctrl+S` |
| Shortcuts & guide | `?` |

## Choose an output

| If you want to… | Choose | What it contains |
| --- | --- | --- |
| Back up a project and keep editing later | **Save** (`.stack.json`) | All poses, FPS, and editor settings such as the camera |
| Use one pose with a sprite-strip importer | **Export → Slice strip PNG** | Raw bottom-to-top slices of the selected pose only, not rendered animation frames |
| Share an animation someone can play and orbit offline | **Export → Interactive viewer** | One standalone HTML file with all poses, FPS, and viewer controls |
| Load the same asset as a sprite stack or voxel volume in an engine | **Export → Sprite stacking asset (.ss)** | All poses, FPS, RGBA slices, dimensions, spacing, pivot, and pixels per unit; no sidecar files |

Try the [six-frame Signal Beacon .ss](examples/signal-beacon.ss)
with the JavaScript or Rust SDK. The [SSFT v1 specification and SDK examples](docs/ss-format.md)
show how to load it and inspect its metadata. An `.ss` file can also be imported
back into STACKFORM, but use **Save** if you want a backup that retains editor settings.

## File formats

### Slice strip PNG

One horizontal strip, `width × count` pixels by `height` pixels. Slice 0 (ground) is leftmost. Transparent pixels are empty voxels.

### Stackform project

A JSON object containing the project dimensions, the horizontal slice strip as an embedded PNG, and the current editor camera/ink metadata. An animated project adds an optional `animation` object with `fps`, a zero-based `selected` index and ordered `frames`. The selected entry is `null` because its PNG is already in the original top-level `sheet`; other entries include `count`, `activeLayer` and their PNG `sheet`. Older single-frame files open as one-frame projects, and older editors can still read the selected pose from a new file.

```json
{
  "format": "stackform",
  "version": 1,
  "name": "Lumen Cap",
  "width": 32,
  "height": 32,
  "count": 32,
  "sheet": "data:image/png;base64,...",
  "editor": { "activeLayer": 24, "color": "#D7FF5B", "view": { } }
}
```

### Use animated slices in a Canvas 2D game

Copy [the optional runtime example](examples/stack-animation.mjs) into your game. Save a `.stack.json` in Stackform and serve it alongside your game. The example loads either a static project or every pose of an animated one; the editor does not use this module.

```js
import { loadStackAnimation, frameAt, sliceRect } from "./stack-animation.mjs";

const response = await fetch("./robot.stack.json");
if (!response.ok) throw new Error("Could not load robot.stack.json");
const clip = await loadStackAnimation(await response.json());
const ctx = document.querySelector("canvas").getContext("2d");
const start = performance.now();

requestAnimationFrame(function draw(now) {
  const pose = frameAt(clip, now - start);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.imageSmoothingEnabled = false;
  for (let z = 0; z < pose.count; z++) {
    ctx.drawImage(pose.image, ...sliceRect(clip, z),
      20, 160 - z * 2, clip.width * 2, clip.height * 2);
  }
  requestAnimationFrame(draw);
});
```

This example draws the stack without rotation; for your own camera, use the same source rectangles with your renderer. Each pose has its own layer count, and its bottom slice is first. These are orbitable layers, not a row of flattened animation sprites.

### Viewer HTML

A single, dependency-free HTML file with the stack embedded. It includes orbit controls, spin, zoom and reset, and can be opened from disk or hosted anywhere. For animated projects it loops from the first frame at the saved FPS, with a separate play/pause button. Playback starts paused if the browser requests reduced motion.

## Tests

```bash
cargo test --offline --locked --manifest-path sdk/rust/Cargo.toml
node --test tests/*.test.cjs
python -m pip install -r tests/requirements-browser.txt
python -m playwright install chromium --only-shell
python tests/browser-roundtrip.py
```

The browser check starts its own local HTTP server. It compares each RGBA layer after importing and exporting a rectangular transparent PNG, reopens an editable JSON project, and checks cancellation, invalid-file handling, draft restore, and timeline playback and editing. It runs desktop Chromium and Chromium with a Pixel 7 profile; emulation isn't an Android device test. Playwright is for tests only, not an app dependency.

## Project files

```text
index.html    shell, icons, dialogs and help
styles.css    complete visual system and responsive layouts
core.js       colour math, voxel volume builder and procedural samples
app.js        editor state, software stage renderer, painter, import/export
screenshot.png
```

## Notes

- Local drafts use the storage key `stackform.draft.v1`.
- Slice count is capped at 128 and each footprint dimension at 128 px for a predictable editor budget.
- The generated viewer uses the same software slice rasterizer as the editor, so exported objects match the stage.
- The three editor samples are generated at runtime. The downloadable Lumen Cap strip is a copy of one sample.

## Report a problem

[Open a bug report](https://github.com/devue4/stackform/issues/new?template=bug_report.md) with the steps you took, what you expected, and your browser or device. For import or export issues, a small example that you can share publicly is especially helpful.

## License

MIT © 2026 Stackform contributors. See [LICENSE](LICENSE).
