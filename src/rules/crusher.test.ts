import { describe, expect, it } from "vitest";
import { bitsOn, CRUSHER, crusherMask, crushSample } from "./crusher";

const without = (...bits: number[]) => bits.reduce((m, b) => m & ~(1 << b), CRUSHER.all);

describe("the bitcrusher", () => {
  it("leaves the music as it is with every bit on (to 24 bits)", () => {
    for (const x of [0, 0.5, -0.5, 0.123456, -0.999]) expect(crushSample(x, CRUSHER.all)).toBeCloseTo(x, 6);
  });

  it("truncates to coarser steps with low bits off", () => {
    const low20 = CRUSHER.all & ~0xfffff; // (the sign and the size's top 3 bits: steps of 1/8)
    expect(crushSample(0.3, low20)).toBe(0.25);
    expect(crushSample(-0.3, low20)).toBe(-0.25); // (toward silence, both halves alike)
  });

  it("drops what needed a high bit, the same on both halves, never louder", () => {
    const no22 = without(22); // (bit 22: half scale)
    expect(crushSample(0.2, no22)).toBeCloseTo(0.2, 6); // (quiet: untouched)
    expect(crushSample(0.6, no22)).toBeCloseTo(0.1, 6); // (loud: half taken off)
    expect(crushSample(-0.6, no22)).toBeCloseTo(-0.1, 6);
    for (let x = -1; x <= 1; x += 0.005) for (const m of [no22, without(21, 22), without(0, 5, 10, 20), without(23), 0]) expect(Math.abs(crushSample(x, m))).toBeLessThanOrEqual(Math.abs(x) + 1e-6);
  });

  it("turns the negative half up positive with the sign off", () => {
    expect(crushSample(-0.25, without(23))).toBeCloseTo(0.25, 6);
    expect(crushSample(0.25, without(23))).toBeCloseTo(0.25, 6);
  });

  it("counts the bits on and keeps a mask to 24 bits", () => {
    expect(bitsOn(CRUSHER.all)).toBe(24);
    expect(bitsOn(without(0, 23))).toBe(22);
    expect(crusherMask({ mask: 0x1ffffff })).toBe(CRUSHER.all);
    expect(crusherMask({ top: 3, bottom: 2 } as never)).toBe(CRUSHER.all); // (the sliders' settings: every bit on)
  });
});
