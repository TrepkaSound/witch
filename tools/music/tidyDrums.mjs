// Tidies drum samples (the composer, 2026-12-03: "put short fades on the ends of the files and convert stereo samples where both
// channels are identical into mono files ... trim the silence off the end"): every WAV in a folder (music/drumkits/ unless named)
// is cut where its sound falls below -60 dBFS for good, given a 20 ms fade to silence there, and saved as mono if its two
// channels are identical. Everything before the fade is kept sample for sample. Each file changed is first copied, as it was, to
// ~/Documents/witch-drumkit-originals/ (outside the project; a dated subfolder if a copy of that name is already there). A file
// already tidy (exactly silent at its end, after a short quiet tail) is left alone, so running it again changes nothing.
// 16-, 24- and 32-bit PCM and 32-bit float WAV; other files are skipped, and a file's extra chunks (markers, metadata) dropped.
//   node tools/music/tidyDrums.mjs [folder] [--dry]     (--dry: say what it would do, change nothing)
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const FLOOR_DB = -60, FADE_MS = 20;
const BACKUP = join(homedir(), "Documents", "witch-drumkit-originals");

/** A WAV's format and samples (`chans[c][i]`, in its own units: integers for PCM, -1..1 for float), or a reason it can't be read. */
export function readWav(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return { error: "not a WAV file" };
  let fmt = null, data = null;
  for (let p = 12; p + 8 <= buf.length;) {
    const id = buf.toString("ascii", p, p + 4), size = buf.readUInt32LE(p + 4), body = p + 8;
    if (id === "fmt ") fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14), sub: size >= 26 ? buf.readUInt16LE(body + 24) : 0 };
    else if (id === "data") data = buf.subarray(body, Math.min(buf.length, body + size));
    p = body + size + (size % 2);
  }
  if (!fmt || !data) return { error: "no format or no sound in it" };
  const format = fmt.format === 0xfffe ? fmt.sub : fmt.format, float = format === 3, bytes = fmt.bits / 8;
  if (!(format === 1 && [16, 24, 32].includes(fmt.bits)) && !(float && fmt.bits === 32)) return { error: `${fmt.bits}-bit ${float ? "float" : "format " + format} isn't handled` };
  const n = Math.floor(data.length / (bytes * fmt.channels)), chans = Array.from({ length: fmt.channels }, () => new Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < fmt.channels; c++) {
    const at = (i * fmt.channels + c) * bytes;
    chans[c][i] = float ? data.readFloatLE(at) : fmt.bits === 16 ? data.readInt16LE(at) : fmt.bits === 24 ? data.readIntLE(at, 3) : data.readInt32LE(at);
  }
  return { rate: fmt.rate, bits: fmt.bits, float, full: float ? 1 : 2 ** (fmt.bits - 1), chans };
}

/** A WAV file's bytes from samples in the given format. */
export function writeWav({ rate, bits, float, full, chans }) {
  const ch = chans.length, n = chans[0].length, bytes = bits / 8, fmtSize = float ? 18 : 16, dataSize = n * ch * bytes;
  const buf = Buffer.alloc(12 + 8 + fmtSize + 8 + dataSize);
  buf.write("RIFF", 0, "ascii"); buf.writeUInt32LE(buf.length - 8, 4); buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii"); buf.writeUInt32LE(fmtSize, 16);
  buf.writeUInt16LE(float ? 3 : 1, 20); buf.writeUInt16LE(ch, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * ch * bytes, 28);
  buf.writeUInt16LE(ch * bytes, 32); buf.writeUInt16LE(bits, 34);
  const d = 20 + fmtSize; buf.write("data", d, "ascii"); buf.writeUInt32LE(dataSize, d + 4);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const at = d + 8 + (i * ch + c) * bytes, v = chans[c][i];
    if (float) buf.writeFloatLE(v, at);
    else { const x = Math.max(-full, Math.min(full - 1, v)); if (bits === 16) buf.writeInt16LE(x, at); else if (bits === 24) buf.writeIntLE(x, at, 3); else buf.writeInt32LE(x, at); }
  }
  return buf;
}

/** The tidied sound, and what was done (null: already tidy, nothing to do). */
export function tidy(wav) {
  const { chans, full, rate, float } = wav, n = chans[0].length, floor = full * 10 ** (FLOOR_DB / 20), fade = Math.round((rate * FADE_MS) / 1000);
  const mono = chans.length === 2 && chans[0].every((v, i) => v === chans[1][i]);
  let last = -1;
  for (let i = n - 1; i >= 0 && last < 0; i--) if (chans.some(c => Math.abs(c[i]) > floor)) last = i;
  const cut = last + 1;
  if (cut === 0) return { skip: "silent" };
  // (already tidy: its last 20 ms lie under the fade's curve scaled to its peak, ending at zero, with no more than two fades'
  // length below the floor at its end; a file tidied before passes, its fade having only shrunk what was there, while a sound
  // cut off loud, or one trailing a long quiet or silent tail, doesn't)
  const fadeAt = (k, len) => 0.5 * (1 + Math.cos((Math.PI * (k + 1)) / len));
  const peak = Math.max(...chans.map(c => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0))), tol = float ? 1e-9 : 1;
  const tidyEnd = n >= fade && n - cut <= 2 * fade && chans.every(c => c[n - 1] === 0 && c.slice(n - fade).every((v, k) => Math.abs(v) <= fadeAt(k, fade) * peak + tol));
  if (tidyEnd && !mono) return null;
  const f = Math.min(cut, fade), keep = mono ? [chans[0]] : chans;
  const out = keep.map(c => {
    if (tidyEnd) return c.slice();
    const o = c.slice(0, cut);
    for (let k = 0; k < f; k++) { const i = cut - f + k, g = fadeAt(k, f); o[i] = float ? o[i] * g : Math.round(o[i] * g); }
    return o;
  });
  return { wav: { ...wav, chans: out }, from: n / rate, to: out[0].length / rate, mono, trimmed: !tidyEnd };
}

function backup(path) {
  let dir = BACKUP;
  if (existsSync(join(dir, basename(path)))) dir = join(BACKUP, new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"));
  mkdirSync(dir, { recursive: true });
  copyFileSync(path, join(dir, basename(path)));
  return dir;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMain) {
  const args = process.argv.slice(2), dry = args.includes("--dry"), folder = args.find(a => !a.startsWith("--")) ?? "music/drumkits";
  const files = readdirSync(folder).filter(f => /\.wav$/i.test(f)).sort();
  let changed = 0, backedUp = null;
  for (const f of files) {
    const path = join(folder, f), wav = readWav(readFileSync(path));
    if (wav.error) { console.log(`skipped  ${f}: ${wav.error}`); continue; }
    const t = tidy(wav);
    if (!t) { console.log(`tidy     ${f}`); continue; }
    if (t.skip) { console.log(`skipped  ${f}: ${t.skip}`); continue; }
    const what = [t.trimmed ? `${t.from.toFixed(2)}s -> ${t.to.toFixed(2)}s, faded` : "", t.mono ? "made mono" : ""].filter(Boolean).join(", ");
    console.log(`${dry ? "would do" : "done    "} ${f}: ${what}`);
    if (dry) continue;
    backedUp = backup(path);
    writeFileSync(path, writeWav(t.wav));
    changed++;
  }
  if (!dry) console.log(changed ? `${changed} changed; the originals copied to ${backedUp}` : "nothing to change");
}
