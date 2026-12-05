// The space pad (rules/spacePad.ts): the middle zone, the distances' rings and the direction.
import { describe, expect, it } from "vitest";
import { SPACE } from "./airAbsorption";
import { fromPad, PAD, radiusOf, toPad } from "./spacePad";

describe("the space pad", () => {
  it("is the music as mixed in the middle zone, the panner faded in across its edge", () => {
    expect(fromPad(0, 0)).toMatchObject({ distance: SPACE.minDistance, around: 0 });
    expect(fromPad(PAD.zone * 0.9, 0).around).toBe(0);
    const mid = fromPad(PAD.zone + PAD.edge / 2, 0).around;
    expect(mid).toBeGreaterThan(0.3); expect(mid).toBeLessThan(0.7);
    expect(fromPad(PAD.zone + PAD.edge, 0)).toMatchObject({ distance: SPACE.minDistance, around: 1 });
  });
  it("runs 10 m at the zone's edge to 3 km at the rim, and back", () => {
    expect(fromPad(0, 1).distance).toBeCloseTo(SPACE.maxDistance, 5);
    expect(fromPad(0, 5).distance).toBeCloseTo(SPACE.maxDistance, 5); // (past the rim: the rim)
    for (const d of [20, 100, 1000]) expect(fromPad(0, radiusOf(d)).distance).toBeCloseTo(d, 5);
  });
  it("puts ahead at the top, right to the right, and round trips a place", () => {
    expect(fromPad(0, 0.5).direction).toBeCloseTo(0); expect(fromPad(0.5, 0).direction).toBeCloseTo(90);
    expect(fromPad(-0.5, 0).direction).toBeCloseTo(-90); expect(Math.abs(fromPad(0, -0.5).direction)).toBeCloseTo(180);
    const p = toPad(250, -45), back = fromPad(p.x, p.y);
    expect(back.distance).toBeCloseTo(250, 5); expect(back.direction).toBeCloseTo(-45, 5);
  });
});
