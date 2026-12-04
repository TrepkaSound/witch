// Choosing variations (rules/tunePlayer.ts): intensity, the parts' average, the 8-bar rule and key shifts.
import { describe, expect, it } from "vitest";
import type { MidiBlock } from "./midiBlocks";
import { keyShift, levelOf, TunePlan, type PlayPart } from "./tunePlayer";

const block = (bars: number, note: number): MidiBlock => ({ bars, barBeats: 4, timeSignature: [4, 4], fromBar: 1, problems: [], notes: [{ note, velocity: 100, channel: 0, beat: 0, length: 1 }] });
const part = (count: number, barsPer = 4, pitched = true): PlayPart => ({ barsPer, pitched, variations: Array.from({ length: count }, (_, i) => block(barsPer, 40 + i)) });
/** A repeatable random sequence. */
const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

describe("choosing variations", () => {
  it("places variations calm to busy", () => { expect([0, 1, 2, 3, 4].map(i => levelOf(i, 5))).toEqual([0, 0.25, 0.5, 0.75, 1]); expect(levelOf(0, 1)).toBe(0.5); });

  it("follows the intensity: low picks the early ones, high the late ones", () => {
    const mean = (intensity: number) => {
      const plan = new TunePlan([part(5)], 4, seeded(7)); plan.intensity = intensity;
      let sum = 0; for (let k = 0; k < 400; k++) sum += plan.variationAt(0, k * 4); return sum / 400;
    };
    expect(mean(0)).toBeLessThan(0.8); expect(mean(1)).toBeGreaterThan(3.2);
    expect(mean(0.5)).toBeGreaterThan(1.5); expect(mean(0.5)).toBeLessThan(2.5);
  });

  it("chooses each part at its own boundaries", () => {
    const plan = new TunePlan([part(5, 4), part(5, 16)], 4, seeded(3));
    const slow = [0, 4, 8, 12].map(b => plan.variationAt(1, b));
    expect(new Set(slow).size).toBe(1);
  });

  it("changes something at every 8-bar line", () => {
    for (let seed = 1; seed < 40; seed++) {
      const plan = new TunePlan([part(3, 4), part(2, 8)], 4, seeded(seed)); plan.intensity = 0;
      for (let line = 8; line <= 64; line += 8) {
        const before = [plan.variationAt(0, line - 8), plan.variationAt(0, line - 4), plan.variationAt(1, line - 8)];
        const now = [plan.variationAt(0, line), plan.variationAt(1, line)];
        const changed = before[1] !== before[0] || now[0] !== before[1] || now[1] !== before[2];
        expect(changed, `seed ${seed}, bar ${line + 1}`).toBe(true);
      }
    }
  });

  it("pulls the parts' average back towards the intensity", () => {
    // with two parts at intensity 0.5, the pair's average stays nearer 0.5 than either part alone wanders
    const plan = new TunePlan([part(5), part(5)], 4, seeded(11));
    let dev = 0; for (let k = 0; k < 300; k++) { const a = levelOf(plan.variationAt(0, k * 4), 5), b = levelOf(plan.variationAt(1, k * 4), 5); dev += Math.abs((a + b) / 2 - 0.5); }
    expect(dev / 300).toBeLessThan(0.15);
  });
});

describe("events and keys", () => {
  it("plays each slot's chosen variation at its place, shifted into the key from the next 8-bar line", () => {
    const plan = new TunePlan([part(1, 4), part(1, 4, false)], 4, seeded());
    expect(plan.events(0, 0, 16).map(e => [e.beat, e.note])).toEqual([[0, 40]]);
    plan.wantShift = 3;
    expect(plan.events(0, 16, 32).map(e => [e.beat, e.note])).toEqual([[16, 40]]); // (bar 5: still the old key)
    expect(plan.events(0, 32, 48).map(e => [e.beat, e.note])).toEqual([[32, 43]]); // (bar 9: the new one)
    expect(plan.events(1, 32, 48).map(e => e.note)).toEqual([40]); // (drums don't move)
  });
  it("shifts the shorter way round", () => {
    expect(keyShift(4, 9)).toBe(5); expect(keyShift(4, 11)).toBe(-5); expect(keyShift(4, 10)).toBe(6); expect(keyShift(4, 4)).toBe(0);
  });
});
