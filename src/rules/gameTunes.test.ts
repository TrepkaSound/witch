import { describe, expect, it } from "vitest";
import { newGame } from "./game";
import { damageBits, damageMask, GAME_TUNES, songStart, tuneIntensity, tuneOnScreen, tuneRoom, tuneSection, tuneSource, tuneSpace } from "./gameTunes";
import { calm, legendRings } from "./slowTime";
import type { MusicCue } from "./musicPlan";
import { TUNING } from "./tuning";

const cue = (c: Partial<MusicCue>): MusicCue => ({ waves: [], nextAt: Infinity, bootUntil: 0, knockedOut: false, siege: 0, ...c });

describe("the composer's tunes in the game", () => {
  it("rises with the waves (up to a cap), a siege and a legend, and falls when she's knocked out", () => {
    expect(tuneIntensity(cue({}))).toBeCloseTo(GAME_TUNES.base);
    expect(tuneIntensity(cue({ waves: [1, 9] }))).toBeGreaterThan(tuneIntensity(cue({ waves: [1] })));
    expect(tuneIntensity(cue({ waves: Array(40).fill(0) }))).toBeCloseTo(GAME_TUNES.waveTop);
    expect(tuneIntensity(cue({ siege: 1, legend: 1, waves: Array(40).fill(0) }))).toBe(1);
    expect(tuneIntensity(cue({ knockedOut: true }))).toBe(0);
  });

  it("picks a section by intensity, keeping the one playing near its edge", () => {
    const s = ["a", "b", "c"];
    expect(tuneSection(0.1, s, null)).toBe("a");
    expect(tuneSection(0.5, s, null)).toBe("b");
    expect(tuneSection(0.95, s, null)).toBe("c");
    expect(tuneSection(0.36, s, "a")).toBe("a"); // (just past a's edge at 1/3: kept)
    expect(tuneSection(0.45, s, "a")).toBe("b");
    expect(tuneSection(0.5, [], null)).toBe("");
  });

  it("hears the source's distance and direction, 0 up the screen (north, -z) and 90 to the right", () => {
    const at = { x: 0, z: 0 };
    expect(tuneSpace(at, { x: 0, z: -10 }, true)).toEqual({ distance: 10, direction: 0, binaural: 0 });
    expect(tuneSpace(at, { x: 10, z: 0 }, false).direction).toBeCloseTo(90);
    expect(tuneSpace(at, { x: -10, z: 0 }, false).direction).toBeCloseTo(-90);
    expect(Math.abs(tuneSpace(at, { x: 0, z: 10 }, false).direction)).toBeCloseTo(180);
    expect(tuneSpace(at, { x: 0, z: 10 }, false).binaural).toBe(1);
  });

  it("starts the song on the bar line", () => {
    expect(songStart(13.5, 4)).toBe(12);
    expect(songStart(0, 4)).toBe(0);
  });

  it("finds no soundsystem at the start of a night, and sees what's under the camera on screen and far off not", () => {
    const g = newGame(5, TUNING);
    expect(tuneSource(g, g.witch)).toBeNull();
    expect(tuneOnScreen(g, g.witch.x, g.witch.z, 16 / 9)).toBe(true);
    expect(tuneOnScreen(g, g.witch.x + 500, g.witch.z, 16 / 9)).toBe(false);
    expect(tuneOnScreen(g, g.witch.x, g.witch.z - 500, 16 / 9)).toBe(false);
  });

  it("hears it through the treehouse's wall on its deck, and only the reverb on foot in a sleeping elder's circle", () => {
    const g = newGame(5, TUNING);
    g.witch = { ...g.witch, mode: "ground", perch: true };
    expect(tuneRoom(g)).toBe("treehouse");
    const ring = legendRings(g).find(r => calm(g.creatures[r.id]));
    expect(ring).toBeTruthy();
    g.witch = { ...g.witch, perch: false, seated: false, x: ring!.x, z: ring!.z };
    expect(tuneRoom(g)).toBe("elder");
    g.witch = { ...g.witch, mode: "treetop" };
    expect(tuneRoom(g)).toBeNull();
    g.witch = { ...g.witch, mode: "ground", x: ring!.x + ring!.r + 5 };
    expect(tuneRoom(g)).toBeNull();
  });

  it("takes bit 17 off at any damage, then 18, 19 and 20 as it grows", () => {
    expect(damageBits(0)).toEqual([]);
    expect(damageBits(0.01)).toEqual([17]);
    expect(damageBits(0.3)).toEqual([17, 18]);
    expect(damageBits(0.6)).toEqual([17, 18, 19]);
    expect(damageBits(1)).toEqual([17, 18, 19, 20]);
    expect(damageMask(0)).toBe(0xffffff);
    expect(damageMask(1)).toBe(0xffffff & ~(0b1111 << 17));
  });

  it("counts home's damage from its speakers", () => {
    const g = newGame(5, TUNING);
    g.party.spellAt = 0; g.party.bootFrom = -1e6; g.clock.time = 1e5; // (long since booted: every speaker on)
    const src = () => tuneSource(g, { x: g.map.dancefloor.x, z: g.map.dancefloor.z });
    expect(src()).not.toBeNull();
    expect(src()!.damage).toBe(0);
    g.speakers[0] = "damaged"; g.speakers[1] = "destroyed";
    expect(src()!.damage).toBeCloseTo(1.5 / g.speakers.length);
  });
});
