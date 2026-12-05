// Distance (rules/airAbsorption.ts): the inverse square law, ISO 9613-1's air absorption, and the shelves that play it.
import { describe, expect, it } from "vitest";
import { airAbsorption, airLoss, airShelves, directionXZ, distanceDb, FIT_AT, reverbGain, SPACE } from "./airAbsorption";
import { bandDb, bankDb } from "./biquadFit";

describe("the level", () => {
  it("falls 4 dB each time the distance doubles (gentler than real life's 6), from 10 m, with no floor", () => {
    expect(distanceDb(10) + 0).toBe(0);
    expect(distanceDb(20)).toBeCloseTo(-4, 5);
    expect(distanceDb(100)).toBeCloseTo(-13.3, 1);
    expect(distanceDb(3000)).toBeCloseTo(-32.9, 1);
  });
});

describe("air absorption (ISO 9613-1)", () => {
  it("matches the standard's table at 20 °C, 50% humidity (dB a km)", () => {
    const perKm = (f: number) => airAbsorption(f) * 1000;
    // ISO 9613-1 table values, 20 °C, 50%: 125 Hz 0.44, 250 Hz 1.31, 500 Hz 2.73, 1 kHz 4.66, 2 kHz 9.86, 4 kHz 29.4, 8 kHz 104
    for (const [f, want] of [[125, 0.44], [250, 1.31], [500, 2.73], [1000, 4.66], [2000, 9.86], [4000, 29.4], [8000, 104]])
      expect(Math.abs(perKm(f) / want - 1), `${f} Hz: ${perKm(f).toFixed(2)} dB/km`).toBeLessThan(0.05);
  });
  it("takes more in dry air at the top", () => expect(airAbsorption(8000, 20, 20)).toBeGreaterThan(airAbsorption(8000, 20, 50)));
  it("stops counting at 60 dB down (gone)", () => expect(airLoss(3000).at(-1)).toBe(60));
});

describe("the shelves", () => {
  it("come within 1 dB of air's loss wherever it's under 10 dB and 2 dB under 20, and cut what air all but removes by 30 dB or more, 50 m to 3 km", () => {
    for (const d of [50, 100, 250, 500, 1000, 2000, 3000]) {
      const bank = airShelves(d, 48000);
      for (const f of FIT_AT) {
        const want = airAbsorption(f) * d, got = -bankDb(bank, f, 48000), at = `${d} m, ${Math.round(f)} Hz: ${got.toFixed(1)} dB for ${want.toFixed(1)}`;
        if (want <= 20) expect(Math.abs(got - want), at).toBeLessThan(want <= 10 ? 1 : 2);
        if (want >= 40) expect(got, at).toBeGreaterThan(30);
      }
    }
  });
  it("sit an octave apart, between the bands", () => expect(airShelves(100).map(s => Math.round(s.frequency))).toEqual([177, 354, 707, 1414, 2828, 5657, 11314]));
});

describe("the filter maths", () => {
  it("matches the browser's: a shelf is its gain well above its corner, nothing well below, half at it", () => {
    const sh = { kind: "highshelf" as const, frequency: 1000, gain: -12, Q: 1 };
    expect(bandDb(sh, 50, 48000)).toBeCloseTo(0, 1); expect(bandDb(sh, 15000, 48000)).toBeCloseTo(-12, 0); expect(bandDb(sh, 1000, 48000)).toBeCloseTo(-6, 1);
    const pk = { kind: "peaking" as const, frequency: 1000, gain: 6, Q: 1.4 };
    expect(bandDb(pk, 1000, 48000)).toBeCloseTo(6, 5); expect(bandDb(pk, 100, 48000)).toBeCloseTo(0, 1);
  });
});

describe("direction", () => {
  it("puts ahead in front, right to the right and behind behind", () => {
    const r = (v: { x: number; z: number }) => [Math.round(v.x * 1000) / 1000 + 0, Math.round(v.z * 1000) / 1000 + 0];
    expect(r(directionXZ(0))).toEqual([0, -1]); expect(r(directionXZ(90))).toEqual([1, 0]); expect(r(directionXZ(180))).toEqual([0, 1]); expect(r(directionXZ(-90))).toEqual([-1, 0]);
  });
});

describe("the distance reverb", () => {
  const db = (d: number) => 20 * Math.log10(reverbGain(d));
  it("is off at 10 m, fades in over the next doubling, then rises 3 dB a doubling against the direct sound", () => {
    expect(reverbGain(10)).toBe(0); expect(reverbGain(5)).toBe(0);
    expect(reverbGain(14)).toBeGreaterThan(0); expect(reverbGain(14)).toBeLessThan(reverbGain(20));
    expect(db(20)).toBeCloseTo(-18, 5); expect(db(40)).toBeCloseTo(-15, 5); expect(db(1280)).toBeCloseTo(0, 5);
  });
  it("so heard on its own it falls 3 dB a doubling slower than the direct sound", () => {
    expect(db(400) + distanceDb(400) - (db(200) + distanceDb(200))).toBeCloseTo(-SPACE.dbPerDoubling + 3.01, 1);
  });
});
