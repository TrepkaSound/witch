# MIDI patterns

Sequencer patterns as MIDI files (`.mid`), exported from your DAW. Each file is a **building block**: the game doesn't care which bar of your project it came from.

## How a block is read

1. **Its start:** the bar its first note is in becomes the block's bar 1. Exporting from bar 33 or from bar 1 gives the same block.
2. **Its length:** from there, rounded up to the next whole bar after the last note ends.
3. **Empty opening bars:** if a block starts with silence (say percussion that comes in on its second bar), put its length in the file name, as a number then `bar` or `bars`: `perc 4 bars.mid`, `perc 4bars.mid`, `fill 1 bar.mid`. The block is then that many bars, ending at the bar line after its last note, so the empty bars at the start are kept.
4. **Feel is kept:** swing, notes off the grid and velocities play exactly as exported; only the whole block moves.
5. **Tempo comes from the game**, not from the file, so a block works at any tempo.
6. **No pickups:** a block never starts before its bar 1 (no notes leading into the bar line).

Bars are counted in the file's time signature (4/4 if it has none).

## Exporting

- **Export as a Standard MIDI File** (type 0 or 1).
- **Drums:** use the notes of the drum kits' slots, MIDI 36 (C1, the kick, slot A) to 51 (D#2, the ride, slot P): see [`../drumkits/README.md`](../drumkits/README.md).

The game reads every file here (a file that can't be read, or whose stated length is too short for its notes, makes the project's tests fail and is listed in the browser's console, starting `midi blocks:`). How it names, chooses and plays the blocks is still to be decided.
