# Tunes

A folder for each tune, holding its parts as MIDI files, each with a number of **variations** for the game to choose between (the composer, 2026-12-04). The sequencer page (`sequencer.html`) plays them: pick the tune at the top.

## The folder: the tune's name and key

`house1 Ec`: the tune's name, a space, then its key, written once for the whole tune:

- the root note: `C`, `C#` or `Db`, `D`, … `B`;
- then `m` for minor (`F#m`), nothing for major (`Bb`), or `c` for chromatic (`Ec`: chromatic, starting on E).

Every pitched part of a tune is written in that key. The game can then move the whole tune into another key (drums never move). Switching between major and minor comes later.

## A file: part, variation length, patch, section

`drums_4_kitA.mid`, `bass_4_Acid bass_a.mid`, separated by underscores:

1. **part:** `drums`, `bass`, `melody`, `pad`, … (what the part is; later it may decide how it's mixed or automated);
2. **variation length** in bars: `4`;
3. **patch:** a drum kit (`kitA` … `kitP`) or a synth patch by name (one saved in the synth lab on the browser you play it in, then the presets; spaces are fine, capitals don't matter, underscores aren't allowed). A name not found plays the Init patch, and the page says so;
4. **section** (optional): `a`, `b`, … A part with a section plays only in that section, alongside the section's other parts. A part with **no section plays in every section** of the tune (the composer, 2026-12-05): a drum part that suits them all, say. If a section has its own part of the same name, that one plays there instead.

## How a file is read

- **Where the variations start:** where the region starts. Export the region from Logic wherever it sits in your project: Logic writes the region's name and time signature at its start, so the reader finds it even if variation 1 opens with rests. (A file exported from bar 1 starts at bar 1.)
- **How many variations:** the region's length (Logic ends the file where the region ends), or the last note's end if that's later, rounded up to whole variations. A 20-bar region of 4-bar variations holds 5. So a silent last variation works too, if the region runs to its end.
- **Calm to busy:** the later variations are busier or heavier.
- A note belongs to the variation it starts in, and is cut off at that variation's end.

## How they're played

- The game sets an **intensity** (0 calm, 1 busiest). Every 8 bars (or at each variation, if they're longer), each part picks a variation near that intensity, with some randomness, so the parts move independently.
- **Parts drop out:** at each choice, how many play is drawn from the intensity. At least one always plays, and often not all of them do; down to one alone now and then.
- Their **collective intensity** is kept close to the game's: if the parts drift heavy or light together, the next pick is nudged back.
- A part may repeat a variation, but **at least one thing changes every 8 bars**.
- **Transpose** (± semitones) and **Mode** (the diatonic and harmonic minor modes, on the tune's root: each note outside it moved to the nearest note in it) come in at the next 4-bar line, on the pitched parts only; drums never move. So does a new **section** picked while the tune plays: the parts start afresh there.
- Each part's mix (volume, pan, sends, mute, solo, and any patch you change or edit there) is remembered by tune and part on your browser. **Save mix** writes it, with the reverb, sidechain and master, to `mix.json` in the tune's folder (on the local copy only): commit that with the tune.
