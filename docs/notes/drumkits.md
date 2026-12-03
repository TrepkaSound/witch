# Drum kits

<!-- summary: The composer's drum kits: the music/drumkits/ folder, its file names (kit and slot in hexadecimal), kit 0 as the base, the loader. -->

The soundtrack's composer's drum samples (2026-12-03): up to 16 kits of up to 16 samples each, in `music/drumkits/` (the composer's guide: `music/drumkits/README.md`). `music/` holds all the composer's new music resources, a subfolder a kind (the composer, 2026-12-03): `drumkits/`, and `midi/` for sequencer patterns (`music/README.md`).

- **Names** (the composer, 2026-12-03): two hexadecimal characters, the kit then the slot, anything after a space, underscore, dash or dot ignored. "Sample 00 will be the kick drum (corresponding to C1) of the first kit. Sample 26 would be the closed hihat (corresponding to F#1) of the third kit." Slot *n* is General MIDI note 36 + *n* (`rules/drumKits.ts` `slotNote`, `noteSlot`, `SLOT_NAMES`).
- **Kit 0 is the base:** a slot a kit lacks plays kit 0's (`kitSample`). The composer's choice, 2026-12-03.
- **The folder** is apart from the project's `samples/` (whose manifest and credits checks every file there must pass).
- **Loading:** `platform/audio/drumKits.ts` bundles every audio file there (`import.meta.glob`), and `DrumKitSamples` fetches and decodes them on a context; `sample(kit, slot)` gives the buffer. A name that doesn't fit, a second file for one slot, or a file that won't decode is left out and listed (`problems`, and the console as `drum kits:`); `src/rules/drumKits.test.ts` fails on a misnamed or doubled file.
- **Not yet played:** step one is the folder and the loader only (the composer, 2026-12-03); how the game plays the kits comes next, from the composer.
