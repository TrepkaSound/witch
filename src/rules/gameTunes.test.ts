import { describe, expect, it } from "vitest";
import { newGame } from "./game";
import { damageBits, damageMask, GAME_TUNES, pointAlong, tuneFuse, songStart, tuneIntensity, tuneOnScreen, tuneRoom, tuneSection, tuneSource, tuneSpace } from "./gameTunes";
import { calm, legendRings } from "./slowTime";
import type { MusicCue } from "./musicPlan";
import { bootPath } from "./bootRing";
import { waveCountdown } from "./party";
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

  it("plays b for the first half of each wave, a for the second, through the boot and before the decks", () => {
    const g = newGame(5, TUNING), ab = ["b", "A"];
    g.party.spellAt = null;
    expect(tuneSection(g, ab)).toBe("A");
    g.party.spellAt = 0; g.party.bootFrom = g.clock.time; g.party.bootUntil = g.clock.time + 30; // (booting)
    expect(tuneSection(g, ab)).toBe("A");
    g.party.bootFrom = -1e4; g.party.bootUntil = -1; // (the boot long done: the fuse on its way to a stone)
    const leg = () => waveCountdown(g.party, g.map, g.clock.time).gone;
    const t0 = g.clock.time;
    let early = false, late = false;
    for (let dt = 0; dt < 2000 && !(early && late); dt += 0.5) {
      g.clock.time = t0 + dt; const gone = leg();
      if (gone > 0.05 && gone < 0.45) { expect(tuneSection(g, ab)).toBe("b"); early = true; }
      if (gone > 0.55 && gone < 0.95) { expect(tuneSection(g, ab)).toBe("A"); late = true; }
    }
    expect(early && late).toBe(true);
    expect(tuneSection(g, ["a"])).toBe("a");
    expect(tuneSection(g, [])).toBe("");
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

  it("finds a point along a path by its length", () => {
    const path: [number, number][] = [[0, 0], [10, 0], [10, 10]];
    expect(pointAlong(path, 5)).toEqual({ x: 5, z: 0 });
    expect(pointAlong(path, 15)).toEqual({ x: 10, z: 5 });
    expect(pointAlong(path, -3)).toEqual({ x: 0, z: 0 });
    expect(pointAlong(path, 99)).toEqual({ x: 10, z: 10 });
  });

  it("hears the fuse from the decks till the first speaker: at the treehouse, then down its path", () => {
    const g = newGame(5, TUNING), path = bootPath(g.map).path;
    g.party.spellAt = null;
    expect(tuneFuse(g)).toBeNull();
    g.party.spellAt = g.clock.time; g.party.bootFrom = undefined; // (cast, still at her decks)
    expect(tuneFuse(g)).toEqual({ x: path[0][0], z: path[0][1] });
    g.party.bootFrom = g.clock.time - 1; // (left the decks a second ago: on its way)
    const f = tuneFuse(g)!;
    expect(Math.hypot(f.x - path[0][0], f.z - path[0][1])).toBeGreaterThan(0);
    expect(tuneSource(g, f)).toBeNull();
    g.party.bootFrom = g.clock.time - 1e4; // (long since: every speaker on, normal rules)
    expect(tuneFuse(g)).toBeNull();
    expect(tuneSource(g, f)).not.toBeNull();
  });
});
