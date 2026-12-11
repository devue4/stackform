# Real Android smoke test

Use Chrome on a physical Android phone. Desktop Chromium with a Pixel 7
profile is useful for regression testing, but it does not test Android file
pickers, touch delivery, or performance on actual hardware.

## Set up

Open the [live editor](https://devue4.github.io/stackform/) in an Incognito
tab so these checks do not replace a personal draft. Keep that tab open
through the reload and reimport checks. Record the phone model, Android
and Chrome versions, date, and orientation. Use a disposable sample, not
personal artwork.

## Run the check

1. **Paint and undo.** In **More actions** under **Samples**, choose
   **Lumen Cap**. Switch to **Paint slice**, pick a contrasting colour,
   and draw a short stroke on the selected slice. **Undo** should remove
   the whole stroke in one step; **Redo** should restore it.
2. **Orbit.** Switch to **3D stage** and drag horizontally, then vertically.
   The model should turn and tilt without changing the painted pixels.
   Start another drag, add a second finger briefly, then keep moving the
   first finger. Check that the first drag still works when the second
   finger lifts.
3. **Animate.** In the timeline, tap **Duplicate**. In pose 2, make a
   visible mark on an outer slice. Tap **Play** in **3D stage** and check
   that both poses appear. Change **FPS** during playback, then tap pose
   2. Playback should stop and leave the marked pose selected.
4. **Reload the draft.** On pose 2, make one last mark and reload the tab
   immediately. Confirm that the last mark, selected pose, pose count,
   and FPS survive. Select pose 1 to make sure its pixels did not change.
5. **Download and reopen.** From **More actions**, tap **Save project
   file**. Use **Import** to reopen the downloaded `.stack.json` from
   Chrome's downloads or Android's file picker. Confirm both poses
   and FPS. Then use **Export → Sprite stacking asset (.ss)**, reimport the
   downloaded `.ss`, and play it again. The poses and FPS should match;
   editor-only settings such as the camera need not match in `.ss`.

If file handling fails, note whether the failure occurred on download, file
selection, import, or playback after import. Repeat a failed step once in
the other orientation and note any difference.

## Report

Record pass/fail per step and the first observable mismatch. For a bug,
include the shortest steps to reproduce, expected and actual behavior,
and optionally a short screen recording of the sample. Do not include
personal files or notifications. Report on the
[STACKFORM issues page](https://github.com/devue4/stackform/issues).

This is a functional smoke test, not a frame-rate benchmark; do not infer
60 FPS from a visual check.
