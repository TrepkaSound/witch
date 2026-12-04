import { describe, expect, it } from "vitest";
import { audible, KICK_SLOTS, SIDECHAIN, sidechainReduction, sidechainThreshold } from "./mixer";

describe("the sidechain compressor's curve", () => {
  it("is keyed by the two kicks, slots A and B", () => expect(KICK_SLOTS).toEqual([0, 1]));
  it("does nothing at amount 0, however loud the kick", () => expect(sidechainReduction(6, 0)).toBe(0));
  it("lowers the threshold with the amount, to -50 dBFS at full", () => {
    expect(sidechainThreshold(0.5)).toBe(-25);
    expect(sidechainThreshold(1)).toBe(-SIDECHAIN.thresholdRange);
    expect(sidechainThreshold(2)).toBe(-50);
  });
  it("turns down by 9/10 of how far the kick is over the threshold (10:1)", () => {
    expect(sidechainReduction(-15, 0.5)).toBeCloseTo(9);
    expect(sidechainReduction(-30, 0.5)).toBe(0);
  });
  it("turns down about 6 dB for kit A's kick (-14 dBFS at velocity 100) at the default amount", () => {
    expect(sidechainReduction(-13.7, SIDECHAIN.amount)).toBeCloseTo(5.67);
  });
});

describe("who is heard", () => {
  const ch = (mute = false, solo = false) => ({ mute, solo });
  it("hears everything when nothing is muted or soloed", () => expect(audible(ch(), false, false)).toEqual({ dry: true, send: true }));
  it("silences a muted channel's send too (post-fader, post-mute)", () => expect(audible(ch(true), false, false)).toEqual({ dry: false, send: false }));
  it("hears only soloed channels, sends and all", () => {
    expect(audible(ch(false, true), true, false)).toEqual({ dry: true, send: true });
    expect(audible(ch(), true, false)).toEqual({ dry: false, send: false });
  });
  it("soloing the reverb plays just the reverb, of every unmuted channel", () => {
    expect(audible(ch(), false, true)).toEqual({ dry: false, send: true });
    expect(audible(ch(true), false, true)).toEqual({ dry: false, send: false });
  });
});
