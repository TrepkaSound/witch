// The composer's tunes in the game (docs/notes/sequencer.md, In the game; app/gameTunes.ts plays them, behind ?tune): where the
// music comes from, how intense it is, which section, and the space it's heard in. The composer, 2026-12-05: "let's incorporate
// this music engine as it stands into my local copy of the game so we can develop how it will respond to gameplay". A first
// guess at the mapping, to be developed by ear (the in-game panel shows it and overrides it). Plain rules.
import { bootPath, bootPulseAt } from "./bootRing";
import { cameraPose } from "./camera";
import { CRUSHER } from "./crusher";
import type { Game } from "./game";
import type { MusicCue } from "./musicPlan";
import { speakersOn, waveCountdown } from "./party";
import { calmRingAt } from "./slowTime";

/** The first mapping's weights: intensity's floor and how much each wave adds (up to `waveTop`), and what a siege nearby, an
 *  angry legend nearby, a woken area's party nearby and her being knocked out add (or take). */
export const GAME_TUNES = { base: 0.2, perWave: 0.08, waveTop: 0.7, siege: 0.45, legend: 0.35, party: 0.1, knockedOut: -0.3 } as const;

/** Where she hears the music from inside (the composer, 2026-12-06): the treehouse "a LPF on the whole music mix as though we are
 *  hearing it through a wall" (its cutoff, Hz), swept down evenly in pitch over the camera's ease into the house
 *  (camera.house.ease: the composer, 2026-12-06, "it should instead only take a second similar to how long it takes for the camera
 *  to zoom in on the character when they get there"); a sleeping elder's circle "we only hear the 'distance' reverb", eased in and
 *  out over `ease` seconds (a time constant). */
export const TUNE_ROOMS = { wallCutoff: 400, ease: 0.3 } as const;

/** Where she is that changes how the music's heard: on the treehouse deck, in a sleeping (or restless) legend's circle on foot, or
 *  neither (null). The same places the world slows (rules/slowTime.ts slowTarget), whether or not it does. */
export function tuneRoom(g: Game): "treehouse" | "elder" | null {
  const w = g.witch;
  if (w.mode !== "ground") return null;
  if (w.perch) return "treehouse";
  return !w.seated && calmRingAt(g, w.x, w.z) ? "elder" : null;
}

/** The nearest playing soundsystem to `at`: the home ring (its dancefloor's centre) once a speaker's on, or a woken area's once
 *  it has risen (as rules/music.ts musicMix finds them); null if none plays. Its damage (0-1) as musicMix counts it: home's, its
 *  speakers damaged (a half each) or destroyed (a whole) of the 12; an area's, the health its siege has taken. */
export function tuneSource(g: Game, at: { x: number; z: number }): { x: number; z: number; distance: number; damage: number } | null {
  const time = g.clock.time, d = g.map.dancefloor, sources: { x: number; z: number; damage: number }[] = [];
  if (speakersOn(g.party, g.map, time, d.speakers.length) > 0 && g.speakers.some(s => s !== "destroyed")) {
    let dmg = 0; for (const s of g.speakers) dmg += s === "damaged" ? 0.5 : s === "destroyed" ? 1 : 0;
    sources.push({ x: d.x, z: d.z, damage: dmg / Math.max(1, g.speakers.length) });
  }
  for (const [key, a] of g.party.areas) if (a.soundsystem && time >= a.at + g.tuning.party.transition) {
    const h = g.combat?.sounds.get(key);
    sources.push({ x: a.soundsystem.x, z: a.soundsystem.z, damage: h && h.max > 0 ? Math.min(1, Math.max(0, 1 - h.hp / h.max)) : 0 });
  }
  let best: { x: number; z: number; distance: number; damage: number } | null = null;
  for (const s of sources) { const distance = Math.hypot(s.x - at.x, s.z - at.z); if (!best || distance < best.distance) best = { ...s, distance }; }
  return best;
}

/** How intense the music should be (0-1), from the game's music cue: the waves so far, a siege or an angry legend nearby, a
 *  woken area's party nearby, her knocked out. */
export function tuneIntensity(cue: MusicCue): number {
  const G = GAME_TUNES;
  const waves = Math.min(G.waveTop, G.base + G.perWave * cue.waves.length);
  const x = waves + G.siege * (cue.siege ?? 0) + G.legend * (cue.legend ?? 0) + G.party * (cue.party ?? 0) + (cue.knockedOut ? G.knockedOut : 0);
  return Math.min(1, Math.max(0, x));
}

/** The section for where the night is (the composer, 2026-12-06: "how about we have section b for the fist half of each wave"):
 *  the tune's second section (b) while the fuse is in the first half of its way to the next stone, its first (a) for the second
 *  half, through the boot, and while the waves are held or there's no spell yet; `half` the share counted as the first half. With
 *  one section, that one. Sections by name, case aside (a before b). */
export const WAVE_SECTION = { half: 0.5 } as const;
export function tuneSection(g: Game, sections: string[]): string {
  const s = [...sections].sort((x, y) => x.toLowerCase().localeCompare(y.toLowerCase()));
  if (s.length < 2) return s[0] ?? "";
  return waveHalf(g) ? s[1] : s[0];
}

/** Whether the fuse is in the first half of its way to the next stone (past the boot, the waves running). */
export function waveHalf(g: Game): boolean {
  const p = g.party, time = g.clock.time;
  if (p.spellAt === null || p.bootFrom === undefined) return false;
  const c = waveCountdown(p, g.map, time);
  return !c.booting && Number.isFinite(c.left) && c.gone < WAVE_SECTION.half;
}

/** Where the music's heard from: its distance (m), its direction (degrees: 0 up the screen, the camera looking north, 90 right),
 *  and the binaural panner's share (all of it off screen, none on). */
export function tuneSpace(at: { x: number; z: number }, source: { x: number; z: number }, onScreen: boolean): { distance: number; direction: number; binaural: number } {
  const dx = source.x - at.x, dz = source.z - at.z;
  return { distance: Math.hypot(dx, dz), direction: Math.hypot(dx, dz) > 1e-6 ? (Math.atan2(dx, -dz) * 180) / Math.PI : 0, binaural: onScreen ? 0 : 1 };
}

/** The music before the first speaker (the composer, 2026-12-06: "The music should start as soon as the witch activates the dj
 *  decks in the treehouse ... binaurally located to the fuse as it moves toward the dancefloor ... Normal audio rules then start
 *  when the first speaker appears"; then, a narrow band-pass first tried: "I think the binaural effect alone does almost enough to
 *  make the sound 'smaller'. Let's just treat the fuse sound source the same as an off-screen dancefloor but with an HPF at 150Hz
 *  so there is the impact of the low-end appearing when the speakers appear"): the high-pass's cutoff (Hz) and where it rests when
 *  open (below hearing), how many filters in a row (two: 24 dB an octave, so the low end is really gone), and how long it takes to
 *  open or close (s: quick, so the low end lands, without a click). */
export const TUNE_FUSE = { cutoff: 150, open: 10, stages: 2, sweep: 0.05 } as const;

/** Where the fuse is (the boot's pulse: rules/bootRing.ts), from the party spell cast at her decks until the first speaker turns
 *  on; null before the spell, or once a speaker's on. Before she leaves her decks it waits at the treehouse's front, where the
 *  boot's path starts. In a game without the spell (?creator=0, the tools: `spellAt` undefined) from when the boot starts. */
export function tuneFuse(g: Game): { x: number; z: number } | null {
  const p = g.party, time = g.clock.time;
  if (p.spellAt === null || (p.spellAt === undefined && p.bootFrom === undefined)) return null;
  if (speakersOn(p, g.map, time, g.map.dancefloor.speakers.length) > 0) return null;
  return pointAlong(bootPath(g.map).path, bootPulseAt(p, g.map, time));
}

/** The point `d` metres along a path (its start before it, its end past it). */
export function pointAlong(path: [number, number][], d: number): { x: number; z: number } {
  if (!path.length) return { x: 0, z: 0 };
  let left = Math.max(0, d);
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i], len = Math.hypot(bx - ax, bz - az);
    if (left <= len) { const k = len > 0 ? left / len : 0; return { x: ax + (bx - ax) * k, z: az + (bz - az) * k }; }
    left -= len;
  }
  const [x, z] = path[path.length - 1];
  return { x, z };
}

/** A soundsystem's damage heard as the bitcrusher's bits off (rules/crusher.ts; the composer, 2026-12-06: "when a soundsystem
 *  sustains any damage, we remove bit 17. As it sustains more damage we remove 18, 19 and then 20 for the most damage"): bit 17 off
 *  at any damage, 18 too from `from[1]`, 19 from `from[2]`, 20 from `from[3]` (quarters: a first guess at "more"). */
export const DAMAGE_BITS = { bits: [17, 18, 19, 20], from: [0, 0.25, 0.5, 0.75] } as const;

/** The bits taken off for a damage (0-1), lowest first. */
export function damageBits(damage: number): number[] {
  if (!(damage > 0)) return [];
  return DAMAGE_BITS.bits.filter((_, i) => damage >= DAMAGE_BITS.from[i]);
}

/** The bitcrusher's mask for a damage: every bit on but damageBits'. */
export const damageMask = (damage: number) => damageBits(damage).reduce((m, b) => m & ~(1 << b), CRUSHER.all as number);

/** The song's beat for the game's: the song's bar 1 on the bar line (`barBeats` beats) the music started from. */
export const songStart = (gameBeat: number, barBeats: number) => Math.floor(gameBeat / barBeats) * barBeats;

/** Whether a point on the ground is in the camera's view, roughly (the camera's pose from the game, its field of view the
 *  tuning's, the ground taken as level with what it looks at): the binaural panner's off-screen test. `aspect`: the screen's
 *  width over its height. */
export function tuneOnScreen(g: Game, x: number, z: number, aspect: number): boolean {
  const lift = g.witch.mode === "rising" || g.witch.mode === "treetop" ? 1 : 0, p = cameraPose(g.camera, lift, g.tuning);
  const a = (p.angle * Math.PI) / 180, sa = Math.sin(a), ca = Math.cos(a), half = Math.tan(((g.tuning.camera.fov ?? 20) * Math.PI) / 360);
  // (the camera above and south of what it looks at, looking north and down: forward (0, -sin, -cos), right +x, up (0, cos, -sin))
  const vx = x - p.tx, vy = -sa * p.distance, vz = z - (p.tz + ca * p.distance);
  const depth = -sa * vy - ca * vz;
  if (depth <= 0) return false;
  const sx = vx / (depth * half * aspect), sy = (ca * vy - sa * vz) / (depth * half);
  return Math.abs(sx) <= 1 && Math.abs(sy) <= 1;
}
