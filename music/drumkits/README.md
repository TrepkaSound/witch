# Drum kits

Copy drum samples straight into this folder (`music/drumkits/`): no subfolders, one file per sound.

## Naming

Every file name starts with **two letters**, A to P (either case):

1. **The kit**, A to P: up to 16 kits.
2. **The slot**, A to P: up to 16 sounds a kit.

After those two, put a space, underscore, dash or dot; anything after that is for you and is ignored. For example `AA kick.wav` is kit A's (the first kit's) kick, and `CG closed hat.wav` is kit C's (the third kit's) closed hi-hat.

Slot letters follow General MIDI's drum map, from MIDI note 36 (C1, as in Ableton and Logic) up:

| Slot | Note | Sound | Slot | Note | Sound |
|---|---|---|---|---|---|
| A | C1 (36) | Kick | I | G#1 (44) | Pedal hi-hat |
| B | C#1 (37) | Kick 2 (General MIDI's side stick) | J | A1 (45) | Low tom |
| C | D1 (38) | Snare | K | A#1 (46) | Open hi-hat |
| D | D#1 (39) | Clap | L | B1 (47) | Low-mid tom |
| E | E1 (40) | Electric snare | M | C2 (48) | Hi-mid tom |
| F | F1 (41) | Low floor tom | N | C#2 (49) | Crash |
| G | F#1 (42) | Closed hi-hat | O | D2 (50) | High tom |
| H | G1 (43) | High floor tom | P | D#2 (51) | Ride |

The slots only roughly follow General MIDI: put whatever sound suits a slot.

## Kit A is the base kit

If a kit has no sample for a slot, **kit A's** plays instead. So make kit A complete, and give the other kits only the sounds that differ from it.

## Files

- **Formats:** WAV is safest (it plays in every browser); AIFF, FLAC, OGG, MP3 and M4A are read too, though Safari may not play OGG.
- **Sample rate:** 48 kHz is best (most computers' output, so nothing is converted); 44.1 kHz is fine too. Higher only makes the files bigger: the game converts them down.
- **Trim** the start tight to the hit, with no silence before it.
- **One file per slot.** Two files for the same kit and slot (say `AA kick.wav` and `AA kick 2.wav`) is a mistake: the first by name is used and the other flagged.

## Tidying

After copying new samples in, run this in Terminal, from the `witch` folder:

```
node tools/music/tidyDrums.mjs
```

It trims the silence off the end of every WAV here (where the sound drops below −60 dBFS), puts a 20 ms fade on the end, and saves stereo files whose two channels are identical as mono. The sound before the fade isn't changed. It first copies each file it changes, as it was, to `Documents/witch-drumkit-originals` in your home folder (outside the project). Files it has already tidied are left alone, so it's safe to run again. Add `--dry` to see what it would do without changing anything.

## Checking

- A file whose name doesn't fit, or a second file for one slot, makes the project's tests fail (`src/rules/drumKits.test.ts`) and is listed in the browser's console, starting `drum kits:`, when the game loads them.
- Add a line to `CREDITS.md` here for every sample you didn't make yourself.

How the game uses the kits: `docs/notes/drumkits.md`.

**The two kicks.** Slots A and B are both kicks (the composer, 2026-12-04: "I've made space for two alternative kick drum sounds"), and either one drives the sequencer's sidechain pumping (`docs/notes/sequencer.md`).
