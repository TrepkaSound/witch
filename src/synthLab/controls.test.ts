// The synth lab's knobs (src/synthLab/controls.ts) and presets: every slider's curve round-trips, every patch setting has a knob,
// and every preset stays in its knobs' ranges.
import { describe, expect, it } from "vitest";
import { GROUPS, toPos, toValue } from "./controls";
import { PRESETS } from "./presets";
import { INIT_PATCH } from "../platform/audio/monosynth";

const controls = GROUPS.flatMap(g => g.controls);

describe("the synth lab's knobs", () => {
  it("has a knob for every patch setting", () => {
    expect(new Set(controls.map(c => c.key))).toEqual(new Set(Object.keys(INIT_PATCH).filter(k => k !== "name")));
  });

  it("maps each slider's ends to its range, and a value back to the same place", () => {
    for (const c of controls) if (c.kind === "range") {
      expect(toValue(c, 0), c.key).toBeCloseTo(c.min, 6);
      expect(toValue(c, 1000), c.key).toBeCloseTo(c.max, 6);
      const mid = toValue(c, 500);
      expect(Math.abs(toPos(c, mid) - 500), c.key).toBeLessThanOrEqual(c.step ? 1000 / ((c.max - c.min) / c.step) : 1);
    }
  });

  it("keeps every preset inside its knobs", () => {
    for (const p of PRESETS) for (const c of controls) {
      const v = p[c.key];
      if (c.kind === "range") { expect(v as number, `${p.name}: ${c.key}`).toBeGreaterThanOrEqual(c.min); expect(v as number, `${p.name}: ${c.key}`).toBeLessThanOrEqual(c.max); }
      else if (c.kind === "choice") expect(c.options, `${p.name}: ${c.key}`).toContain(v);
    }
  });
});
