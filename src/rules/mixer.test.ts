import { describe, expect, it } from "vitest";
import { audible, KICK_SLOTS, SIDECHAIN, sidechainReduction } from "./mixer";

describe("the sidechain's ducking", () => {
  it("is keyed by the two kicks, slots A and B", () => expect(KICK_SLOTS).toEqual([0, 1]));
  it("does nothing at amount 0, however loud the kick", () => expect(sidechainReduction(6, 0)).toBe(0));
  it("ducks by the amount's depth while the kick is over the threshold, whatever its level", () => {
    expect(sidechainReduction(-13.7, 0.5)).toBe(12); expect(sidechainReduction(-10.1, 0.5)).toBe(12);
    expect(sidechainReduction(-17, 0.5)).toBe(0);
    expect(sidechainReduction(-17, 0.5, -20)).toBe(12);
  });
  it("ducks about 10 dB at the default amount, and kit A's kicks (-13.7, -10.1 dBFS) pass the default threshold", () => {
    expect(sidechainReduction(-13.7, SIDECHAIN.amount)).toBeCloseTo(9.6);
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
