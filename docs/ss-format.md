# SSFT v1 (.ss)

SSFT is a self-contained, renderer-independent sprite stack and voxel-volume
asset. It is separate from Stackform's editable .stack.json v1 and PNG slice
export. No external image, JSON, dimensions, FPS or scale are required.

The `.ss` extension is not unique to Stackform. Identify an SSFT file by its
`SSFT` magic bytes, then check the version. For example,
[SpriteStack.dev's `.ss` v1](https://spritestack.dev/en/docs/spec/) is a
ZIP-based static voxel format, not SSFT; the files are not interchangeable.

All numeric fields are little-endian. Floats are IEEE-754 binary32. Offsets
and sizes are in bytes. FourCC fields are literal ASCII.

## Header and directory

| Offset | Type | Field |
| ---: | --- | --- |
| 0 | u8[4] | Magic: SSFT |
| 4 | u16 | Version: 1 |
| 6 | u16 | Flags: bit 0 set exactly when more than one pose; other bits zero |
| 8 | u32 | layer_width: width per slice in texels, 1–128 |
| 12 | u32 | layer_height: height per slice in texels, 1–128 |
| 16 | u32 | layer_count: total stored layers across all poses, 1–1024 |
| 20 | f32 | layer_spacing: finite and positive |
| 24 | f32[3] | pivot: X, Y, Z, all finite |
| 36 | f32 | pixels_per_unit: finite and positive |
| 40 | u32 | Directory entry count: 2 |

The asset header is exactly 40 bytes. The directory count and its two
16-byte entries follow. Each entry contains FourCC at +0, absolute section
offset (u32) at +4, stored section size (u32) at +8, and decoded payload size
(u32) at +12. The directory order is FRMS, then TEXS. Sections appear in the
same order, start at byte 76, and are contiguous, with no padding or trailer.

### FRMS: timeline

Contains a pose count (u32, 1–8), FPS (u16, 1–24), selected pose index (u16,
zero-based), then one layer count (u32, 1–128) per pose. Counts sum to the
asset header's layer_count. A static asset has one pose and selected index
zero. Stored and decoded sizes are both 8 + 4 × pose count. To loop from
the saved selection, advance from that index every 1/FPS seconds and wrap.

### TEXS: texture data

The 8-byte metadata prefix contains encoding (u16, **1** = straight-alpha
RGBA8, R/G/B/A byte order), compression (u16, **0** = none), and reserved
(u32, **0**). v1 supports just this encoding and compression. Decoders
reject others. The rest is raw pixel data: timeline order, then
bottom-to-top slices within a pose, then top-to-bottom rows, X fastest.
No row or layer padding. All bytes are preserved even at alpha 0.
Decoded payload size is exactly width × height × total layers × 4.
Stored size is decoded payload size plus 8. Max payload: 64 MiB.

A decoder must reject unknown versions, flags and texture metadata,
invalid dimensions and counts, nonfinite or invalid transforms,
truncated/overlapping/misplaced sections, trailing data and size mismatches.
Validate before allocating based on untrusted sizes.

## Rendering coordinates

X goes right, Y goes down, and Z goes up from the bottom slice. A voxel
at (x, y, z) has center (x + 0.5, y + 0.5, z × layer_spacing) in asset pixels.
Subtract the pivot and divide by pixels_per_unit to get world coordinates;
adapt axis conventions to your engine. For voxel rendering, alpha 0 is
empty; every nonzero-alpha cell has the stored RGBA color. Use unit X/Y voxel
sizes and layer_spacing as voxel height, in asset pixels. For sprite
stacking draw the same slices bottom-to-top with the same placement. Camera,
blending and rendering API are left to the engine.

## Stackform

- **Export → Sprite stacking asset (.ss)** exports every timeline pose.
  Dimensions come from the project. New assets use the current Spread, a
  centered ground pivot, and 1 pixel per unit. Imported assets retain their
  transforms, even if the editor clamps its preview Spread.
- Import or drop an .ss file to edit it. The editor uses the existing
  project replacement guard. SS carries renderable art, not undo, camera,
  tools or the project name. Export back to SS directly for byte-exact
  RGBA, including invisible RGB: the existing JSON and draft paths still
  use browser PNG conversion, which may change RGB under non-opaque alpha.
- Existing .stack.json, PNG and HTML exports keep their previous behavior.

## SDKs

Download [Signal Beacon (.ss)](../examples/signal-beacon.ss) to test a
24 × 24 animated asset: 6 poses, 20 bottom-to-top layers per pose, 6 FPS.
It is a direct export of the editable Signal Beacon project.

For renderer integration, download [the 148-byte render check (.ss)](../examples/ss-render-check.ss).
Each slice is 2 × 2, with `[1, 2]` layers per pose, spacing 1.5, pivot
`[0.5, 0.5, 1]`, and 2 pixels per unit. At 4 FPS, a loop starting from the
saved selection shows pose **1 → 0 → 1** at **0 → 250 → 500 ms** (zero-based).

| Pose | Cell (x, y, z) | Stored RGBA | World-space center before adapting axes |
| --- | --- | --- | --- |
| 0 | (0, 0, 0) | [255, 0, 0, 255] | (0, 0, −0.5) |
| 1 | (0, 0, 0) | [0, 255, 0, 255] | (0, 0, −0.5) |
| 1 | (1, 0, 1) | [0, 0, 255, 128] | (0.5, 0, 0.25) |

In pose 1, cell (0, 0, 1) retains RGBA `[7, 8, 9, 0]` but must not
produce geometry. All other unlisted cells are zero. Check decoded alpha
independently of blending; this fixture does not prescribe a camera or
blending implementation.

To check an exported file before loading it in an engine, run the inspector
from the repository root with Node.js:

    node examples/inspect-ss.cjs examples/signal-beacon.ss

It validates the file and prints JSON metadata (dimensions, per-pose layer
counts, timing, pivot, scale and encoding) without dumping pixels. An invalid
file prints an error to stderr and returns a nonzero exit status.

JavaScript: include sdk/ss.js for the browser global StackformSS, or use Node:

    const ss = require("./sdk/ss.js");
    const asset = ss.decode(fileBytes);
    const firstLayer = asset.layer(asset.selected, 0);
    const firstCell = asset.rgbaAt(asset.selected, 0, 0, 0);

[Run the Canvas 2D example](https://devue4.github.io/stackform/examples/ss-canvas.html)
or read [its source](../examples/ss-canvas.html). The example renders the file's
saved pose first, plays at its FPS, and draws pixels bottom-to-top using the
stored spacing, pivot and scale. Serve the repository over HTTP to try it
locally; the example does not need the editor or a sidecar asset.

The accessors return byte views. To encode, pass layerWidth, layerHeight,
layerSpacing, pivot, pixelsPerUnit, fps, selected and frames to ss.encode.
Frames is an array of poses, each an array of raw RGBA layers.

Rust: add the crate at sdk/rust as a path dependency:

    use stackform_ss::SsAsset;

    let asset = SsAsset::from_file("robot.ss")?;

Run tests with Node and stable Rust:

    node --test tests/*.test.cjs
    cargo test --offline --locked --manifest-path sdk/rust/Cargo.toml
