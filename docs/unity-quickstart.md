# From STACKFORM to Unity 6

You can follow along with the [Lumen Cap sample strip](https://devue4.github.io/stackform/examples/lumen-cap.png), or export your own from the [editor](https://devue4.github.io/stackform/) using **Export → Slice strip PNG**.

## Slice the texture

1. Copy the PNG into your Unity project's `Assets` folder. Select it and set **Texture Type** to **Sprite (2D and UI)** and **Sprite Mode** to **Multiple**.
2. Set **Filter Mode** to **Point (no filter)** and **Compression** to **None** for the initial import. Set **Max Size** at or above the strip's actual size and check platform overrides. Lumen Cap is **1024 × 32 px**. Use **32 Pixels Per Unit** if you want to match the scale in the example below. Click **Apply**.
3. In **Sprite Editor → Slice**, choose **Grid by Cell Size**. Enter **32 × 32** for Lumen Cap, or your own layer dimensions. Use zero **Offset** and **Padding**, and **Center** for the pivot. Click **Slice**, then **Apply**. Lumen Cap has **32** cells. If Sprite Editor is unavailable, check that the **2D Sprite** package is installed.
4. Expand the texture in the Project window and inspect the first and last slice. The strip is ordered by X coordinate: the leftmost cell is the ground layer (index 0), and the rightmost is the roof. Do not use alphabetical name order to determine which slices go first.

## Render the layers as a stack

Slicing creates the individual sprites, not a 3D model or a ready-made Unity prefab. In a sprite-stack renderer, use the same in-plane rotation and centre for every layer, then lift subsequent layers upward and increase their draw order so they can cover lower layers. As a starting point, one source pixel of lift at 32 pixels per unit is a Y offset of `index / 32f` Unity units. Compare the silhouette with the editor before plugging it into your game.

## Check the import

Reopen the original PNG in STACKFORM with slice count **32** and leave **Remove near-white background** off so intentional light pixels stay visible. Paint one pixel, export again, and reimport that PNG in Unity using the same settings. Keep the original project as a `.stack.json` file if you need to recover the editor state.

Unity reference: [Cut out sprites from a texture](https://docs.unity.com/en-us/engine/6000.0/manual/unity2d/sprite/use-editor).
