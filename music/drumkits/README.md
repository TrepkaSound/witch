# Drum kits

Copy drum samples straight into this folder (`music/drumkits/`): no subfolders, one file per sound.

## Naming

Every file name starts with **two characters**, 0–9 or A–F (hexadecimal, either case):

1. **The kit**, 0 to F: up to 16 kits.
2. **The slot**, 0 to F: up to 16 sounds a kit.

After those two, put a space, underscore, dash or dot; anything after that is for you and is ignored. For example `00 kick.wav` is kit 0's kick, and `26 closed hat.wav` is kit 2's (the third kit's) closed hi-hat.

Slot *n* plays on MIDI note 36 + *n*, following General MIDI's drum map (36 = C1, as in Ableton and Logic):

| Slot | Note | Sound | Slot | Note | Sound |
|---|---|---|---|---|---|
| 0 | C1 (36) | Kick | 8 | G#1 (44) | Pedal hi-hat |
| 1 | C#1 (37) | Side stick | 9 | A1 (45) | Low tom |
| 2 | D1 (38) | Snare | A | A#1 (46) | Open hi-hat |
| 3 | D#1 (39) | Clap | B | B1 (47) | Low-mid tom |
| 4 | E1 (40) | Electric snare | C | C2 (48) | Hi-mid tom |
| 5 | F1 (41) | Low floor tom | D | C#2 (49) | Crash |
| 6 | F#1 (42) | Closed hi-hat | E | D2 (50) | High tom |
| 7 | G1 (43) | High floor tom | F | D#2 (51) | Ride |

The slots only roughly follow General MIDI: put whatever sound suits a slot.

## Kit 0 is the base kit

If a kit has no sample for a slot, **kit 0's** plays instead. So make kit 0 complete, and give the other kits only the sounds that differ from it.

## Files

- **Formats:** WAV is safest (it plays in every browser); AIFF, FLAC, OGG, MP3 and M4A are read too, though Safari may not play OGG.
- **Trim** the start tight to the hit, with no silence before it.
- **One file per slot.** Two files for the same kit and slot (say `00 kick.wav` and `00 kick 2.wav`) is a mistake: the first by name is used and the other flagged.

## Checking

- A file whose name doesn't fit, or a second file for one slot, makes the project's tests fail (`src/rules/drumKits.test.ts`) and is listed in the browser's console, starting `drum kits:`, when the game loads them.
- Add a line to `CREDITS.md` here for every sample you didn't make yourself.

How the game uses the kits: `docs/notes/drumkits.md`.
