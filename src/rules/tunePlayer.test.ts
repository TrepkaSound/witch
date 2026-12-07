// Choosing variations (rules/tunePlayer.ts): intensity, the parts' average, the 8-bar rule and key shifts.
import { describe, expect, it } from "vitest";
import type { MidiBlock } from "./midiBlocks";
import { intoMode, MODES, modeNamed } from "./modes";
import { chooseEvery, levelOf, TunePlan, type PartFile, type PlayPart } from "./tunePlayer";

const block = (bars: number, note: number): MidiBlock => ({ bars, barBeats: 4, timeSignature: [4, 4], fromBar: 1, problems: [], notes: [{ note, velocity: 100, channel: 0, beat: 0, length: 1 }] });
const file = (count: number, barsPer = 4, first = 40): PartFile => ({ barsPer, variations: Array.from({ length: count }, (_, i) => block(barsPer, first + i)) });
const part = (count: number, barsPer = 4, pitched = true): PlayPart => ({ pitched, everywhere: file(count, barsPer), sections: {} });
/** A repeatable random sequence. */
const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

describe("choosing variations", () => {
  it("places variations calm to busy", () => { expect([0, 1, 2, 3, 4].map(i => levelOf(i, 5))).toEqual([0, 0.25, 0.5, 0.75, 1]); expect(levelOf(0, 1)).toBe(0.5); });

  it("follows the intensity: low picks the early ones, high the late ones", () => {
    const mean = (intensity: number) => {
      const plan = new TunePlan([part(5)], 4, seeded(7)); plan.intensity = intensity;
      let sum = 0; for (let k = 0; k < 400; k++) sum += plan.variationAt(0, k * 8); return sum / 400;
    };
    expect(mean(0)).toBeLessThan(0.8); expect(mean(1)).toBeGreaterThan(3.2);
    expect(mean(0.5)).toBeGreaterThan(1.5); expect(mean(0.5)).toBeLessThan(2.5);
  });

  it("chooses every 8 bars, or at each variation if they're longer", () => {
    expect([1, 2, 4, 8, 16, 3].map(b => chooseEvery(file(2, b)))).toEqual([8, 8, 8, 8, 16, 9]);
    const plan = new TunePlan([part(5, 4), part(5, 16)], 4, seeded(3));
    expect(new Set([0, 4, 8, 12].map(b => plan.variationAt(1, b))).size).toBe(1);
    expect(plan.variationAt(0, 4)).toBe(plan.variationAt(0, 0));
  });

  it("lets parts drop out, fewer at low intensity, at least two of them (one more layer, Nick 2026-12-06)", () => {
    const playing = (intensity: number) => {
      const plan = new TunePlan([part(3), part(3), part(3), part(3), part(3)], 4, seeded(5)); plan.intensity = intensity;
      const counts: number[] = [];
      for (let bar = 0; bar < 800; bar += 8) counts.push([0, 1, 2, 3, 4].filter(p => plan.variationAt(p, bar) >= 0).length);
      return counts;
    };
    const calm = playing(0), mid = playing(0.5), busy = playing(1), avg = (c: number[]) => c.reduce((a, b) => a + b, 0) / c.length;
    for (const c of [calm, mid, busy]) expect(Math.min(...c)).toBeGreaterThanOrEqual(2);
    expect(avg(calm)).toBeLessThan(avg(mid)); expect(avg(mid)).toBeLessThan(avg(busy));
    expect(calm.filter(n => n === 2).length).toBeGreaterThan(0); // (two alone, now and then)
    expect(mid.filter(n => n === 5).length).toBeLessThan(mid.length / 2); // (all together, not most of the time)
  });

  it("keeps the drums on at least 2 of any 3 choices in a row (24 bars), at any intensity", () => {
    for (const intensity of [0, 0.5, 1]) for (const seed of [1, 2, 3]) {
      const plan = new TunePlan([part(4, 4, false), part(2), part(5, 8), part(1), part(1)], 4, seeded(seed)); plan.intensity = intensity;
      const on = Array.from({ length: 300 }, (_, i) => plan.variationAt(0, i * 8) >= 0);
      for (let i = 0; i + 3 <= on.length; i++) expect(on.slice(i, i + 3).filter(Boolean).length).toBeGreaterThanOrEqual(2);
    }
  });

  it("plays about one layer more than the intensity draws (Nick, 2026-12-06)", () => {
    const parts = [part(3), part(3), part(3), part(3), part(3), part(3), part(3)];
    const plan = new TunePlan(parts, 4, seeded(9)); plan.intensity = 0.3;
    let layers = 0; for (let bar = 0; bar < 4000; bar += 8) layers += parts.filter((_, p) => plan.variationAt(p, bar) >= 0).length;
    // drawn alone: 1 + 6 parts at 0.2 + 0.7 * 0.3 = 0.41 each, about 3.5
    expect(layers / 500).toBeGreaterThan(4.2); expect(layers / 500).toBeLessThan(4.8);
  });

  it("changes something at every 8-bar line", () => {
    for (let seed = 1; seed < 40; seed++) {
      const plan = new TunePlan([part(3, 4), part(2, 8)], 4, seeded(seed)); plan.intensity = 0;
      for (let line = 8; line <= 64; line += 8) {
        const changed = [0, 1].some(p => plan.variationAt(p, line) !== plan.variationAt(p, line - 8));
        expect(changed, `seed ${seed}, bar ${line + 1}`).toBe(true);
      }
    }
  });

  it("pulls the parts' average back towards the intensity", () => {
    // with two parts at intensity 0.5, the pair's average stays nearer 0.5 than either part alone wanders
    const plan = new TunePlan([part(5), part(5)], 4, seeded(11));
    let dev = 0, n = 0;
    for (let k = 0; k < 600; k++) {
      const a = plan.variationAt(0, k * 8), b = plan.variationAt(1, k * 8);
      if (a >= 0 && b >= 0) { dev += Math.abs((levelOf(a, 5) + levelOf(b, 5)) / 2 - 0.5); n++; } // (both playing)
    }
    expect(n).toBeGreaterThan(100); expect(dev / n).toBeLessThan(0.15);
  });
});

describe("events and keys", () => {
  it("plays each slot's chosen variation at its place, shifted from the next 4-bar line", () => {
    // (one part a plan: a part alone never rests)
    const plan = new TunePlan([part(1, 4)], 4, seeded()), drums = new TunePlan([part(1, 4, false)], 4, seeded());
    expect(plan.events(0, 0, 15).map(e => [e.beat, e.note])).toEqual([[0, 40]]); // (bars 1-4, short of the 5th's 32nd before)
    plan.wantShift = 3; drums.wantShift = 3;
    expect(plan.events(0, 16, 32).map(e => [e.beat, e.note])).toEqual([[16, 43]]); // (bar 5: the next 4-bar line)
    expect(drums.events(0, 32, 48).map(e => e.note)).toEqual([40]); // (drums don't move)
  });
  it("moves the pitched parts' notes into a mode from the next 4-bar line, before transposing; drums never", () => {
    // notes C, C#, D# over E (written in E): E Phrygian dominant is E F G# A B C D
    const notes = (ns: number[], pitched = true): PlayPart => ({ pitched, sections: {}, everywhere: { barsPer: 4, variations: [{ ...block(4, 0), notes: ns.map((note, i) => ({ note, velocity: 100, channel: 0, beat: i, length: 1 })) }] } });
    const plan = new TunePlan([notes([60, 61, 63])], 4, seeded()), drums = new TunePlan([notes([60, 61, 63], false)], 4, seeded());
    expect(plan.events(0, 0, 15).map(e => e.note)).toEqual([60, 61, 63]); // (bars 1-4: as written)
    for (const p of [plan, drums]) { p.root = 4; p.wantMode = modeNamed("Phrygian dominant"); p.wantShift = 2; }
    expect(plan.events(0, 16, 32).map(e => e.note)).toEqual([62, 62, 64]); // (bar 5, the next 4-bar line: C stays; C# and D# halfway, down to C and D; then +2)
    expect(drums.events(0, 16, 32).map(e => e.note)).toEqual([60, 61, 63]);
  });
});

describe("sections", () => {
  // drums everywhere; a bass in a and another in b; keys only in b
  const parts = (): PlayPart[] => [
    { pitched: false, everywhere: file(1, 4, 36), sections: {} },
    { pitched: true, everywhere: null, sections: { a: file(1, 4, 50), b: file(1, 4, 60) } },
    { pitched: true, everywhere: null, sections: { b: file(1, 8, 70) } },
  ];
  it("plays the section's own files and those for every section; the others rest", () => {
    const plan = new TunePlan(parts(), 4, seeded(2)); plan.wantSection = "a"; plan.intensity = 1;
    expect(plan.variationAt(2, 0)).toBe(-1); expect(plan.countAt(2, 0)).toBe(0);
    expect(plan.events(1, 0, 16).every(e => e.note === 50)).toBe(true);
  });
  it("switches at the next 4-bar line while playing, starting the new section's parts there", () => {
    for (let seed = 1; seed < 20; seed++) {
      const plan = new TunePlan(parts(), 4, seeded(seed)); plan.wantSection = "a"; plan.intensity = 1;
      plan.events(1, 0, 6); // (bars 1-2 scheduled)
      plan.wantSection = "b";
      expect(plan.sectionAt(3)).toBe("a"); expect(plan.sectionAt(4)).toBe("b");
      const bass = plan.events(1, 16, 32);
      for (const e of bass) expect(e.note).toBe(60);
      // the 8-bar keys start at bar 5 (the switch), their variation from its start
      if (plan.variationAt(2, 4) >= 0) expect(plan.events(2, 16, 20).map(e => [e.beat, e.note])).toEqual([[16, 70]]);
    }
  });
});

describe("modes", () => {
  it("has the seven diatonic modes and the seven of the harmonic minor, seven notes each", () => {
    expect(MODES.length).toBe(14);
    for (const m of MODES) expect(m.steps.length, m.name).toBe(7);
    expect(modeNamed("Ionian (major)")!.steps).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(modeNamed("Aeolian (natural minor)")!.steps).toEqual([0, 2, 3, 5, 7, 8, 10]);
    expect(modeNamed("Harmonic minor")!.steps).toEqual([0, 2, 3, 5, 7, 8, 11]);
    expect(modeNamed("Phrygian dominant")!.steps).toEqual([0, 1, 4, 5, 7, 8, 10]);
  });
  it("leaves notes in the mode, moves the rest to the nearest (a tie down)", () => {
    const major = modeNamed("Ionian (major)")!;
    expect([60, 61, 62, 63, 64, 66].map(n => intoMode(n, 0, major))).toEqual([60, 60, 62, 62, 64, 65]);
    expect(intoMode(61, 1, major)).toBe(61); // (on C#, C# is the root)
  });
});
