// The composer's tunes in the game, in place of its own music (docs/notes/sequencer.md, In the game): the link switch ?tune (the
// first tune in music/tunes/) or ?tune=<name> (e.g. ?tune=house1). Each frame: the nearest playing soundsystem, the intensity and
// section from the game (rules/gameTunes.ts; the panel's overrides over them), the space it's heard in (the binaural panner fading
// in over a second when it goes off screen), on the game's beat (app/sound.ts calls it).
import { beatAt, bpmAt } from "../rules/beat";
import { waveCountdown } from "../rules/party";
import { STEP, type Game } from "../rules/game";
import { damageBits, damageMask, tuneFuse, tuneIntensity, tuneOnScreen, tuneRoom, tuneSection, tuneSource, tuneSpace } from "../rules/gameTunes";
import type { MusicCue } from "../rules/musicPlan";
import { GameTunes } from "../platform/audio/gameTunes";
import { logCaughtError } from "../platform/caughtError";
import { TunePanel } from "./tunePanel";

/** `?tune` asked for (its name, "" for the first tune), or null: the game's own music. */
export function tuneParam(): string | null { try { return new URLSearchParams(location.search).get("tune"); } catch { return null; } }

/** How quickly the binaural panner fades in or out as the soundsystem leaves or comes on screen (seconds). The composer,
 *  2026-12-05: "when it comes onscreen the mix fades from 100% to 0%". */
const BINAURAL_FADE = 1;

export class TunesInGame {
  readonly player: GameTunes;
  private panel: TunePanel | null = null;
  private section: string | null = null;
  private binaural = 0;
  private last = performance.now();

  constructor(ctx: AudioContext, destination: AudioNode, wanted: string) {
    this.player = new GameTunes(ctx, destination, wanted);
    this.player.load().then(() => {
      const t = this.player.tune;
      if (t) this.panel = new TunePanel(t.folder, this.player.sections);
    }).catch(e => logCaughtError(e, "tunes load"));
  }

  /** A frame. `volume`: the music's (slider and potions); `lead`: the context's output latency. */
  update(game: Game, cue: MusicCue, volume: number, lead: number, running: boolean): void {
    const now = performance.now(), dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const p = this.player;
    if (!p.seq) return;
    const src = tuneSource(game, game.witch), auto = tuneIntensity(cue), o = this.panel?.overrides;
    const intensity = o?.intensity ?? auto;
    this.section = o?.section ?? tuneSection(game, p.sections);
    const aspect = typeof innerWidth === "number" && innerHeight > 0 ? innerWidth / innerHeight : 16 / 9;
    // (no soundsystem yet but the decks on: heard from the fuse as from a soundsystem off screen, whether it's on screen or not)
    const fuse = src ? null : tuneFuse(game);
    const sp = src ? tuneSpace(game.witch, src, tuneOnScreen(game, src.x, src.z, aspect)) : fuse ? tuneSpace(game.witch, fuse, false) : null;
    if (fuse) this.binaural = 1;
    else if (sp) this.binaural += Math.max(-dt / BINAURAL_FADE, Math.min(dt / BINAURAL_FADE, sp.binaural - this.binaural));
    // (the tempo the world's full speed's: slowed, in the treehouse or an elder's circle, the song keeps it on its own clock)
    // (the world's time as drawn, between its fixed steps (app/hooks.ts), so the beat followed doesn't jitter by a step)
    const time = Math.max(0, game.clock.time - (1 - (game.alpha ?? 1)) * STEP * (game.timeScale ?? 1)), bpm = bpmAt(game.beat, time), free = (game.timeScale ?? 1) < 1, room = tuneRoom(game);
    const damage = src?.damage ?? 0, off = damageBits(damage);
    p.update({ fuse: !!fuse, mask: damageMask(damage), beat: beatAt(game.beat, time), bpm, running, free, room, wallSweep: game.tuning.camera.house?.ease ?? 1, intensity, section: this.section, space: sp && { ...sp, binaural: this.binaural }, volume, lead });
    if (!this.panel) return;
    const n = p.now(), dir = sp ? (Math.abs(sp.direction) < 1 ? "ahead" : Math.abs(sp.direction) > 179 ? "behind" : `${Math.round(Math.abs(sp.direction))}° ${sp.direction < 0 ? "left" : "right"}`) : "";
    this.panel.show(auto, [
      n ? `bar ${n.bar} · section ${n.section || "–"}${this.section !== n.section ? ` (→ ${this.section})` : ""}` : running ? "starting…" : "paused",
      this.waveLine(game),
      `intensity ${intensity.toFixed(2)}  (game ${auto.toFixed(2)})`,
      `  waves ${cue.waves.length} · siege ${(cue.siege ?? 0).toFixed(2)} · legend ${(cue.legend ?? 0).toFixed(2)}`,
      `  party ${(cue.party ?? 0).toFixed(2)}${cue.knockedOut ? " · knocked out" : ""}`,
      fuse && sp ? `the fuse ${Math.round(sp.distance)} m ${dir} · as off screen, low end cut` : sp ? `soundsystem ${Math.round(sp.distance)} m ${dir} · ${sp.binaural ? "off" : "on"} screen` : "no soundsystem playing: silent",
      ...(src ? [`damage ${Math.round(damage * 100)}% · ${off.length ? `bits ${off.join(", ")} off` : "every bit on"}`] : []),
      `binaural ${Math.round(this.binaural * 100)}% · ${Math.round(bpm)} bpm${free ? " (own time: the world slowed)" : ""}`,
      ...(room ? [room === "treehouse" ? "in the treehouse: through a wall" : "in an elder's circle: reverb only"] : []),
      ...(n?.parts.map(x => `  ${x.part.padEnd(8)} ${!x.of ? "–" : x.v < 0 ? "resting" : `${x.v + 1} of ${x.of}`}`) ?? []),
    ]);
  }

  /** The panel's line on the wave: how far the fuse is to the next stone (b for the first half, a after). */
  private waveLine(game: Game): string {
    const c = waveCountdown(game.party, game.map, game.clock.time);
    if (game.party.spellAt === null) return "waiting for the decks: a";
    if (c.booting) return `booting ${Math.round(c.boot * 100)}%: a`;
    if (!Number.isFinite(c.left)) return "waves held: a";
    return `fuse ${Math.round(c.gone * 100)}% to the next stone (${Math.round(c.left)} s): ${c.gone < 0.5 ? "first half, b" : "second half, a"}`;
  }

  dispose(): void { this.player.dispose(); this.panel?.dispose(); }
}
