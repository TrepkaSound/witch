// The space pad (sequencerLab/spacePad.ts; docs/notes/sequencer.md, Space): direction and distance as one circle, the listener in
// the middle, ahead at the top (the composer, 2026-12-05: "Combine the direction and distance controls into one circular
// interface with a small zone in the middle where we just hear the normal stereo mix"). Plain arithmetic.
//
// A point on the pad (x right, y ahead; the rim at radius 1):
// - inside the zone: 10 m, and the binaural panner out of it (the music as mixed);
// - across the zone's edge: the panner faded in (so crossing it is smooth), still at 10 m;
// - beyond: the distance, 10 m at the edge to 3 km at the rim, evenly by ratio (each ring a step of the same feel).
import { SPACE } from "./airAbsorption";

export const PAD = { zone: 0.14, edge: 0.08 } as const;

/** Where the distances start (radius): the zone's edge crossed. */
const OUT = PAD.zone + PAD.edge;

/** A point's distance (m), direction (degrees: 0 ahead, 90 right, -90 left, ±180 behind) and how far it's out of the zone (0 in
 *  it, 1 past its edge: the binaural mix's share). */
export function fromPad(x: number, y: number): { distance: number; direction: number; around: number } {
  const r = Math.min(1, Math.hypot(x, y)), direction = r > 1e-6 ? (Math.atan2(x, y) * 180) / Math.PI : 0;
  const e = Math.min(1, Math.max(0, (r - PAD.zone) / PAD.edge)), around = e * e * (3 - 2 * e); // (smoothstep)
  const distance = r <= OUT ? SPACE.minDistance : SPACE.minDistance * Math.pow(SPACE.maxDistance / SPACE.minDistance, (r - OUT) / (1 - OUT));
  return { distance, direction, around };
}

/** The radius a distance sits at (past the zone's edge; the reference distance at the edge itself). */
export const radiusOf = (distance: number) =>
  OUT + (1 - OUT) * Math.min(1, Math.max(0, Math.log(distance / SPACE.minDistance) / Math.log(SPACE.maxDistance / SPACE.minDistance)));

/** The point for a distance and direction (from settings saved before the pad: just past the zone's edge at 10 m). */
export function toPad(distance: number, direction: number): { x: number; y: number } {
  const r = radiusOf(distance), a = (direction * Math.PI) / 180;
  return { x: r * Math.sin(a), y: r * Math.cos(a) };
}
