// The bitcrusher (docs/notes/sequencer.md, Damage; platform/audio/crusherWorklet.ts runs it on the audio thread). The composer,
// 2026-12-06: "Instead of sliders, let me try tick boxes for whether each of the 24 bits is active. The sound should not get louder
// as bits are removed." Each sample is taken as a 24-bit word in sign and magnitude (bit 23 the sign, bits 22 to 0 its size), the
// bits not ticked masked off it, and it's read back at the same scale: no gain made up. Sign and magnitude rather than two's
// complement so that taking a bit off can only make a sample quieter, the two halves of the wave alike (in two's complement a
// negative sample's high bits are on, and taking one off makes it louder). A low bit off: coarser steps toward silence (grit). A
// high bit off: what needed it falls back by that much (a harsh fold-down on the loud parts). The sign off: the negative half
// turned up positive (full-wave rectified: an octave up, buzzy). Plain rules.

/** The word's size (bits), and the mask with every bit on. */
export const CRUSHER = { word: 24, all: 0xffffff } as const;

/** The bits on (bit 0 the lowest, bit 22 the highest of the size, bit 23 the sign). */
export interface CrusherSettings { mask: number }
export const CRUSHER_OFF: CrusherSettings = { mask: CRUSHER.all };

/** A mask kept to the word's 24 bits (anything else, or a setting saved before the mask: every bit on). */
export const crusherMask = (s: Partial<CrusherSettings> | null | undefined): number =>
  typeof s?.mask === "number" && Number.isFinite(s.mask) ? Math.round(s.mask) & CRUSHER.all : CRUSHER.all;

/** How many bits are on. */
export function bitsOn(mask: number): number { let n = 0; for (let m = mask & CRUSHER.all; m; m &= m - 1) n++; return n; }

/** A sample (-1 to 1) through the crusher, only `mask`'s bits kept of its 24-bit word. Self-contained: the worklet runs this very
 *  function's text. */
export function crushSample(x: number, mask: number): number {
  const full = 8388608; // (2^23: the size's full scale)
  let m = Math.round(Math.abs(x) * full);
  if (m > full - 1) m = full - 1;
  m &= mask & 0x7fffff; // (the size's 23 bits, masked)
  return (x < 0 && (mask & 0x800000) ? -m : m) / full; // (the sign kept only if its bit is on)
}
