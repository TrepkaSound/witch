// MIDI blocks (music/midi/; docs/notes/drumkits.md, MIDI blocks; the composer, 2026-12-03: "can we work so it doesn't matter what
// bar they are exported from and you use these as building blocks"): a Standard MIDI File read as a block of whole bars. The bar
// its first note is in is the block's bar 1, wherever it sat in the DAW's project; it runs to the next whole bar after its last
// note ends ("If this is not stated, assume that rounding up to the next whole bar will suffice"), or, where the file's name
// states a length ("perc 4 bars.mid": "where there are empty opening bars I will state how long the block should be"), that many
// bars back from there. No pickups ("I won't use pickups"). Timing within the block and velocities are kept; tempo is the game's.
// A note up to a 32nd early is still on its bar line (played early), and a note ending up to a 32nd past a bar line doesn't add a
// bar. Plain rules: no Web Audio here.

/** A note of a block: when it starts and how long it lasts, in quarter notes from the block's start (a note played a hair early
 *  on bar 1 starts just below 0). */
export interface BlockNote { note: number; velocity: number; channel: number; beat: number; length: number }

export interface MidiBlock {
  /** whole bars long, and a bar's length in quarter notes (4 in 4/4, 3 in 6/8) */
  bars: number; barBeats: number;
  timeSignature: [number, number];
  /** in time order */
  notes: BlockNote[];
  /** where it came from in the export (bar 1 its start), for a reader's checks */
  fromBar: number;
  /** what's odd about it, in plain words (the block still reads) */
  problems: string[];
}

export interface RawNote { note: number; velocity: number; channel: number; tick: number; end: number }
/** A read file: its notes and time signatures; `firstTick`, its first event of any kind (Logic puts a region's name and time
 *  signature where the region starts, so this is the region's start even when it opens with rests), and `endTick`, its tracks'
 *  last end (Logic ends the track where the region ends). */
export interface Smf { ppq: number; notes: RawNote[]; signatures: { tick: number; num: number; den: number }[]; firstTick: number; endTick: number }

/** A length stated in a file name: a number then "bar" or "bars" ("perc 4 bars.mid", "fill 1bar.mid"), or null. */
export function statedBars(name: string): number | null {
  const m = /(\d+)\s*bars?(?![a-z])/i.exec(name.slice(name.lastIndexOf("/") + 1));
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** A Standard MIDI File's notes (every track's, merged) and time signatures, or why it can't be read. */
export function readSmf(bytes: Uint8Array): Smf | { error: string } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tag = (p: number) => String.fromCharCode(...bytes.subarray(p, p + 4));
  if (bytes.length < 14 || tag(0) !== "MThd") return { error: "not a MIDI file" };
  const division = view.getUint16(12);
  if (division & 0x8000) return { error: "its timing is in SMPTE frames, not beats (export with musical timing)" };
  const ppq = division, notes: RawNote[] = [], signatures: Smf["signatures"] = [];
  let firstTick = Infinity, endTick = 0;
  for (let p = 8 + view.getUint32(4); p + 8 <= bytes.length;) {
    const size = view.getUint32(p + 4), body = p + 8, end = Math.min(bytes.length, body + size);
    if (tag(p) === "MTrk") { const t = readTrack(bytes, body, end, notes, signatures); firstTick = Math.min(firstTick, t.first); endTick = Math.max(endTick, t.end); }
    p = body + size;
  }
  notes.sort((a, b) => a.tick - b.tick || a.note - b.note);
  signatures.sort((a, b) => a.tick - b.tick);
  return { ppq, notes, signatures, firstTick: Number.isFinite(firstTick) ? firstTick : 0, endTick };
}

/** A track's notes and signatures added to the lists; its first event's tick and its end's. */
function readTrack(b: Uint8Array, p: number, end: number, notes: RawNote[], sigs: Smf["signatures"]): { first: number; end: number } {
  const open = new Map<number, RawNote[]>(); // (notes sounding, by channel and note: first on, first off)
  let tick = 0, status = 0, first = Infinity;
  const vlq = () => { let v = 0, c; do { c = b[p++]; v = v * 128 + (c & 0x7f); } while (c & 0x80 && p < end); return v; };
  const off = (ch: number, note: number) => { const q = open.get(ch * 128 + note); const n = q?.shift(); if (n) n.end = tick; };
  while (p < end) {
    tick += vlq();
    first = Math.min(first, tick);
    let s = b[p];
    if (s & 0x80) p++; else s = status; // (running status)
    if (s === 0xff) { const type = b[p++], len = vlq(); if (type === 0x58 && len >= 2) sigs.push({ tick, num: b[p], den: 2 ** b[p + 1] }); p += len; if (type === 0x2f) break; continue; }
    if (s === 0xf0 || s === 0xf7) { p += vlq(); continue; }
    status = s;
    const kind = s & 0xf0, ch = s & 0x0f;
    if (kind === 0xc0 || kind === 0xd0) { p += 1; continue; }
    const d1 = b[p], d2 = b[p + 1]; p += 2;
    if (kind === 0x90 && d2 > 0) { const n = { note: d1, velocity: d2, channel: ch, tick, end: -1 }; notes.push(n); const k = ch * 128 + d1; open.set(k, [...(open.get(k) ?? []), n]); }
    else if (kind === 0x80 || kind === 0x90) off(ch, d1);
  }
  for (const q of open.values()) for (const n of q) n.end = tick; // (never let go: to the track's end)
  return { first, end: tick };
}

/** A read file as a block (`stated`: the length its name gives, in bars, or null). */
export function toBlock(smf: Smf, stated: number | null): MidiBlock {
  const { ppq, notes } = smf, problems: string[] = [];
  if (!notes.length) return { bars: stated ?? 1, barBeats: 4, timeSignature: [4, 4], notes: [], fromBar: 1, problems: ["it has no notes"] };
  const slack = ppq / 8, first = notes[0].tick;
  // the bar grid: from the last time signature at or before the first note (its tick is a bar line), else 4/4 from the start
  const sig = [...smf.signatures].reverse().find(s => s.tick <= first + slack) ?? { tick: 0, num: 4, den: 4 };
  const barTicks = (ppq * 4 * sig.num) / sig.den;
  const barOf = (t: number) => Math.floor((t - sig.tick + slack) / barTicks);
  let startBar = barOf(first);
  const lastEnd = Math.max(...notes.map(n => Math.max(n.end, n.tick + 1)));
  const endBar = Math.max(startBar + 1, Math.ceil((lastEnd - sig.tick - slack) / barTicks));
  if (stated !== null) {
    if (endBar - stated > startBar) problems.push(`its name says ${stated} bar${stated === 1 ? "" : "s"}, but its notes span ${endBar - startBar}: read as ${endBar - startBar}`);
    else startBar = endBar - stated;
  }
  const startTick = sig.tick + startBar * barTicks, bars = endBar - startBar;
  if (smf.signatures.some(s => s.tick > startTick + slack && s.tick < startTick + bars * barTicks - slack && (s.num !== sig.num || s.den !== sig.den)))
    problems.push(`its time signature changes inside it: read in ${sig.num}/${sig.den} throughout`);
  return {
    bars, barBeats: barTicks / ppq, timeSignature: [sig.num, sig.den], fromBar: Math.round(startTick / barTicks) + 1, problems,
    notes: notes.map(n => ({ note: n.note, velocity: n.velocity, channel: n.channel, beat: (n.tick - startTick) / ppq, length: (n.end - n.tick) / ppq })),
  };
}

/** A MIDI file as a block, by its name (for a stated length) and bytes; or why it can't be read. */
export function readBlock(name: string, bytes: Uint8Array): MidiBlock | { error: string } {
  const smf = readSmf(bytes);
  return "error" in smf ? smf : toBlock(smf, statedBars(name));
}
