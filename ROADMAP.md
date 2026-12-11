# STACKFORM roadmap

This is an ordered backlog, not a release calendar. Keep the editor install-free, usable on touch and desktop, and compatible with GitHub Pages. Routine work goes through small tested pull requests.

## Now: make editing and saving dependable

- [x] Protect edited work before replacing a project via New, PNG/JSON import, or Samples (#1).
- [x] Publish a known-good 32-slice PNG and a Unity 6 import guide (#2).
- [x] Exercise editor → PNG → editor and editor → JSON → editor in a browser. Include a rectangular slice, a layer with transparency, a malformed file, and a cancelled replacement. Compare output pixels or layer data, not just a toast.
- [ ] Smoke-test Chrome on a real Android phone: touch paint, orbit, undo/redo, download, reload/restore. Check keyboard-only and reduced-motion paths on desktop.
- [x] Add one small CI gate for the existing Node tests and the smallest reliable browser smoke test. Keep dev tooling out of the app runtime.
- [ ] Profile a representative dense stack while orbiting on a mid-range phone. Measure frame time and memory before changing the renderer or undo storage. Investigate allocation and full-layer snapshots only if the recording shows a bottleneck.

## Next: make assets easier to finish

- [x] Timeline with editable frames, playback/FPS, version 1 project compatibility, and a browser save/reopen test.
- [x] Export all poses as a standalone, orbitable HTML viewer (#8).
- [ ] Prototype onion skinning after gathering real timeline feedback.
- Prioritize selection/transforms and palettes before layer groups or direct voxel painting. Confirm shortcuts work with focus and touch alternatives exist before shipping.

## Later: integration based on demand

- [x] Demonstrate playback of existing project files in Canvas 2D without introducing another format.
- [x] Ship self-contained SSFT assets, JavaScript and Rust SDKs, cross-language tests, and an animated sample. See the [SSFT v1 specification](docs/ss-format.md).
- Keep PNG slices and editable project JSON stable. Evaluate Unity/Godot helpers or frame-sheet export based on feedback.
- Treat VOX and OBJ conversion as later work; validate orientation, transparency, and file compatibility before committing to either.

## Reaching game developers

- Show paint → orbit → export in the README; keep the editor and sample usable without installing a package.
- Collect specific feedback from actual users before adding new export formats. Prepare a short showcase with a demo for relevant communities; publish only where permitted and approved.
- Track organic stars toward 100 alongside forks, reproducible issues, and evidence people successfully import assets. A star count is a goal, not a deadline.

## Known engineering risks

- Editor and exported HTML use separate renderer implementations in `app.js`. The browser suite compares stack pixels for an animated, rectangular fixture with unequal pose depths, transparency, and outlines at one fixed camera. Keep this check passing when changing either renderer.
- One browser-local draft is not a substitute for a backup. Keep explicit JSON download easy to find; test quota failure and restore behavior before changing storage.
- Layer limits and non-square strip guesses deserve regression tests. Do not silently rescale or reorder existing data.
