# Tunes

A folder for each tune, holding its parts as MIDI files, each with a number of **variations** for the game to choose between (the composer, 2026-12-04). The sequencer page (`sequencer.html`) plays them: pick the tune at the top.

## The folder: the tune's name and key

`house1 Ec`: the tune's name, a space, then its key, written once for the whole tune:

- the root note: `C`, `C#` or `Db`, `D`, … `B`;
- then `m` for minor (`F#m`), nothing for major (`Bb`), or `c` for chromatic (`Ec`: chromatic, starting on E).

Every pitched part of a tune is written in that key. The game can then move the whole tune into another key (drums never move). Switching between major and minor comes later.

## A file: section, part, variation length, patch

`a_drums_4_kitA.mid`, `a_bass_4_Acid bass.mid`, separated by underscores:

1. **section:** `a`, `b`, … (any name without an underscore);
2. **part:** `drums`, `bass`, `melody`, `pad`, … (what the part is; later it may decide how it's mixed or automated);
3. **variation length** in bars: `4`;
4. **patch:** a drum kit (`kitA` … `kitP`) or a synth patch by name (one saved in the synth lab on the browser you play it in, then the presets; spaces are fine, capitals don't matter). A name not found plays the Init patch, and the page says so.

## How a file is read

- **Where the variations start:** where the region starts. Export the region from Logic wherever it sits in your project: Logic writes the region's name and time signature at its start, so the reader finds it even if variation 1 opens with rests. (A file exported from bar 1 starts at bar 1.)
- **How many variations:** the region's length (Logic ends the file where the region ends), or the last note's end if that's later, rounded up to whole variations. A 20-bar region of 4-bar variations holds 5. So a silent last variation works too, if the region runs to its end.
- **Calm to busy:** the later variations are busier or heavier.
- A note belongs to the variation it starts in, and is cut off at that variation's end.

## How they're played

- The game sets an **intensity** (0 calm, 1 busiest). At each of its own variation boundaries, each part picks a variation near that intensity, with some randomness, so the parts move independently.
- Their **collective intensity** is kept close to the game's: if the parts drift heavy or light together, the next pick is nudged back.
- A part may repeat a variation, but **at least one thing changes every 8 bars**.
- **Key changes** land on an 8-bar line: the pitched parts move the shorter way round (at most 6 semitones), drums never. Major to minor isn't done yet.
- Each part's mix (volume, pan, sends, mute, solo, and any patch you change or edit there) is remembered by tune and part.
