import { describe, expect, it } from "vitest";
import { hallImpulse } from "./hallImpulse";

const SR = 48000;
/** The level (dB) of a stretch, from its energy. */
function level(x: Float32Array, from: number, to: number): number {
  let e = 0;
  for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) e += x[i] * x[i];
  return 10 * Math.log10(e / ((to - from) * SR));
}
/** What's left above about 6 kHz (a sample minus its neighbours' average). */
const highs = (x: Float32Array) => x.map((v, i) => v - 0.5 * ((x[i - 1] ?? 0) + (x[i + 1] ?? 0)));
/** What's below about 300 Hz (two gentle low-passes in a row). */
function lows(x: Float32Array): Float32Array {
  const c = 1 - Math.exp((-2 * Math.PI * 300) / SR), out = new Float32Array(x.length);
  let a = 0, b = 0;
  for (let i = 0; i < x.length; i++) { a += c * (x[i] - a); b += c * (a - b); out[i] = b; }
  return out;
}

describe("the hall's impulse", () => {
  const [l, r] = hallImpulse(5, SR);
  it("runs on to 70 dB down, at about 1 energy each side", () => {
    expect(l.length / SR).toBeCloseTo(5 * (70 / 60) + 0.012, 2);
    for (const x of [l, r]) expect(x.reduce((e, v) => e + v * v, 0)).toBeCloseTo(1, 5);
  });
  it("falls about 60 dB over the decay (5 s), down low", () => {
    const lo = lows(l), drop = level(lo, 0.05, 0.15) - level(lo, 4.95, 5.05);
    expect(drop).toBeGreaterThan(55); expect(drop).toBeLessThan(65);
  });
  it("falls the same way at 0.25 s", () => {
    const s = lows(hallImpulse(0.25, SR)[0]), drop = level(s, 0.02, 0.04) - level(s, 0.24, 0.26);
    expect(drop).toBeGreaterThan(48); expect(drop).toBeLessThan(62);
  });
  it("is wide: the two sides don't match", () => {
    let lr = 0, ll = 0, rr = 0;
    for (let i = 0; i < l.length; i++) { lr += l[i] * r[i]; ll += l[i] * l[i]; rr += r[i] * r[i]; }
    expect(Math.abs(lr / Math.sqrt(ll * rr))).toBeLessThan(0.05);
  });
  it("darkens: by 0.4 of the decay the highs have fallen over 40 dB (the band crossings are gentle), the lows about 24", () => {
    const h = highs(l), lo = lows(l);
    const top = level(h, 0.05, 0.15) - level(h, 1.95, 2.05), bottom = level(lo, 0.05, 0.15) - level(lo, 1.95, 2.05);
    expect(top).toBeGreaterThan(40); expect(bottom).toBeGreaterThan(20); expect(bottom).toBeLessThan(30);
  });
  it("builds up smoothly rather than starting with a click", () => expect(Math.abs(l[0])).toBe(0));
  it("is the same every time", () => expect(hallImpulse(5, SR)[0][1000]).toBe(l[1000]));
});
