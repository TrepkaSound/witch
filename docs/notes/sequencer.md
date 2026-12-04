# The sequencer

<!-- summary: sequencer.html: MIDI blocks looped on channels (drum kits, the synth) through a simple mixer with a sidechain bus and a hall reverb; the drum player, the look-ahead scheduler. -->

The soundtrack's composer asked (2026-12-03): "We'd better make a drum player then! This will of course evolve into a sequencer to play other parts using the synth we built and maybe other sound sources too. Maybe we can make a dashboard for the sequencer - very simple to start with, but enough to test playing midi blocks for drums, bass, melodies etc alongside each other, and a basic mixer for these channels." It's a test page; the game doesn't use it yet. The blocks and kits: `docs/notes/drumkits.md`; the synth: `docs/notes/synth-lab.md`.

- **The page:** `sequencer.html` (dev server `/sequencer.html`; in the build's pages, `vite.config.ts`), its code `src/sequencerLab/page.ts`. Play and stop (or Space), tempo, the position; a strip a channel: name, sound (a drum kit, a synth preset, or a patch saved in the synth lab on this browser), block (the files in `music/midi/`), volume (-60 to +6 dB; the bottom silent), pan, reverb send, mute, solo, a meter, remove; the hall reverb's and the sidechain's strips; a master fader, meter and a clip light (no limiter: the composer wants headroom, not limiting). Option- or shift-click resets a fader. Remembered on the browser (`localStorage` `witch.sequencer`).
- **The sidechain bus** (2026-12-04; `platform/audio/sequencerBuses.ts`, its curve `rules/mixer.ts`, the compressor `platform/audio/sidechainWorklet.ts`). The composer: "route all non-drum buses through a 'sidechain' bus and add a sidechain compressor to that bus which responds to the kick drum in the drum bus. Include a control for the amount of sidechain pumping."
  - Every non-drum channel (and the reverb, unless its "Pumps with the kick" is off) goes through a real compressor. Its key is the kicks, drum slots A and B ("either slot A or B as I've made space for two alternative kick drum sounds"), taken before the drum channel's fader, so muting the drums still pumps.
  - 10:1, hard knee. The attack is fixed at 1 ms. Release runs 20–1000 ms (default 180). The amount lowers the threshold from 0 to −50 dBFS (default 40%: −20 dBFS).
  - The strip shows how much it's turning down. It's a real compressor, so a louder kick pumps harder.
- **The hall reverb** (2026-12-04; `platform/audio/sequencerBuses.ts`, its impulse `platform/audio/hallImpulse.ts`, tested). The composer: "a 5s decay time, should be wide and smooth and diffused, should have frequencies below 200Hz filtered off, and have some mild pitch modulation applied to the signal going into it"; decay "ranging from 0.25s to 10s but we can default at 5s".
  - What goes in is summed to mono, cut below 200 Hz (24 dB an octave), and split into two sides. Each side is delayed 20 ms (the pre-delay), with a slow wobble of ±4 cents at 0.31 and 0.23 Hz.
  - It then goes into a convolver with a made impulse:
    - dense noise from the start (diffused) and a different noise in each ear (wide);
    - a 12 ms build-up, so it starts smoothly;
    - highs dying sooner than the body: below 1 kHz it takes the whole decay, the mids 0.7 of it, above 4 kHz 0.4 of it.
  - A new decay makes a new hall once the slider rests; the old one rings out.
  - The return has a volume, mute, solo and a meter. It's solo-safe: when channels are soloed it plays just their sends, and soloing it plays every channel's reverb alone.
  - Each channel has a send after its fader and mute (as in Logic), off by default.
- **Timing** (`rules/sequencer.ts`, tested): every channel loops its block from beat 0, so blocks of different lengths stay lined up on bar lines; a note played a hair early sounds that hair before each loop (on beat 0 at the very start).
- **The scheduler** (`platform/audio/sequencer.ts`): a timer every 25 ms schedules the next 120 ms of notes on the audio clock, so timing doesn't depend on the page's main thread; a tempo change takes effect from the end of what's already scheduled. Synth note-offs are kept in order with the ons (an off before an on at the same moment). A hidden browser tab slows timers to about once a second, so playback breaks up there: the game is played in front.
- **Channels** (`platform/audio/sequencerChannel.ts`): the source, then volume, mute and solo, pan and a meter tap, into the master. A synth channel's synth is shut down entirely when it's removed or becomes drums (`Monosynth.dispose`). The synth's oscillator code loads once an audio context, however many synths.
- **The drum player** (`platform/audio/drumPlayer.ts`): one-shot samples at scheduled times by General MIDI note (36 slot A), gain (velocity/127)^1.5 (`rules/drumKits.ts` `velocityGain`), the closed (G) and pedal (I) hats cutting the open hat (K), and a new open hat the last (`CHOKES`), with a 5 ms fade.
- **The synth with times:** `Monosynth.noteOn/noteOff` take a time on the audio clock (in time order). A voice's first note starts from silence at its time: with no envelope before it, the browser started the attack's ramp from when it was asked for, so the first note faded in early (found by measurement, fixed).
- **Checked (2026-12-03, offline renders):** kicks every beat at 124 BPM for 4 bars land within 0.02 ms; at a tempo change from 120 to 140 the beats go from 0.5 s to 0.4286 s apart, nothing doubled or lost; synth notes within half a millisecond (mono, and poly chords on fresh voices), and nothing before the first; the closed hat cuts an open hat by 75 dB; the "Coven house 1" groove on kit A peaks at -5.9 dBFS through the master at 0 dB. Played live in the page: the position kept time, no console errors. Not yet heard by the composer.
- **Checked (2026-12-04, offline renders; the composer hasn't heard it yet):**
  - **Sidechain:** with a 200 Hz tone through it and the drum fader at silence, at the default amount and release kit A's kick A (−13.7 dBFS at velocity 100) ducks it 5.4 dB and kick B (−10.1 dBFS) 8.4 dB. Both are back within 1 dB by about 0.4 s. A snare doesn't pump it, and amount 0 does nothing.
  - **Reverb:**
    - It starts 21.6 ms after a click.
    - The decay measured 4.7 s at the 5 s setting, 9.6 s at 10 s and 0.22 s at 0.25 s (500 Hz and below).
    - The left/right correlation is 0.01 (wide).
    - The low cut is −6 dB at 200 Hz, −25 at 100 and −48 at 50.
    - The pitch wobble measured ±4.0 cents.
  - **In the page:** playing it showed up to 8.4 dB of turning down, and the reverb meter moved with a send up. No console errors.
