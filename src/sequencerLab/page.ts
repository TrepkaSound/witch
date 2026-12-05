// The sequencer dashboard (sequencer.html; docs/notes/sequencer.md; the composer, 2026-12-03: "very simple to start with, but
// enough to test playing midi blocks for drums, bass, melodies etc alongside each other, and a basic mixer for these channels"):
// transport, channel strips (source, block, volume, pan, reverb send, mute, solo, meter), the hall reverb's return, the sidechain
// bus (amount, release, how much it's turning down) and a master with a clip light. Remembered on this browser. A tune (music/tunes/)
// replaces the channels with its section's parts, each choosing its variations by the intensity, in the key chosen.
import { DrumKitSamples, drumKitFiles } from "../platform/audio/drumKits";
import { loadMidiBlocks } from "../platform/audio/midiBlocks";
import { INIT_PATCH, type SynthPatch } from "../platform/audio/monosynth";
import { Sequencer } from "../platform/audio/sequencer";
import { loadTunes, sectionNames, tuneChannels, type Tune, type TuneChannel, type TunePart } from "../platform/audio/tunes";
import { REVERB_DEFAULTS, SIDECHAIN_DEFAULTS, type ReverbSettings, type SidechainSettings } from "../platform/audio/sequencerBuses";
import { SPACE_DEFAULTS, type SpaceSettings } from "../platform/audio/sequencerSpace";
import { fromPad, toPad } from "../rules/spacePad";
import { spacePad } from "./spacePad";
import { FADER_MAX, FADER_MIN, peakOf, type Channel, type ChannelSettings, type Source } from "../platform/audio/sequencerChannel";
import { kitsFound, letter } from "../rules/drumKits";
import { REVERB, SIDECHAIN } from "../rules/mixer";
import { barAndBeat } from "../rules/sequencer";
import { MODES, modeNamed } from "../rules/modes";
import { TUNE } from "../rules/tunePlayer";
import { NOTE_NAMES } from "../rules/tunes";
import { patchEditor } from "../synthLab/editor";
import { PRESETS } from "../synthLab/presets";
import { readMix, writeMix, type TuneMix } from "./tuneMixes";

const STORE = "witch.sequencer";
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text) e.textContent = text;
  return e;
};

/** A tune playing: its folder, section, the intensity (0-1), the transposition (semitones) and the mode its pitched parts are
 *  moved into (rules/modes.ts; null: as written). */
interface TuneChoice { folder: string; section: string; intensity: number; transpose: number; mode: string | null }
interface Saved {
  tempo: number; master: number; channels: ChannelSettings[]; sidechain: SidechainSettings; reverb: ReverbSettings; space: SavedSpace;
  /** null: the channels above, looping blocks; else a tune, its channels' mix kept by "folder/part" */
  tune: TuneChoice | null; tuneMix: Record<string, ChannelSettings>;
  /** each tune's buses as last left (while it plays, the buses above are its) */
  tuneBuses: Record<string, Buses>;
}
type Buses = Pick<TuneMix, "master" | "reverb" | "sidechain">;
/** The space as set here: the pad's point (none: placed from the distance and direction, as saved before the pad) and the
 *  binaural mix asked for (heard only as far as the pad is out of its middle). */
type SavedSpace = SpaceSettings & { pad?: { x: number; y: number } };
const preset = (name: string) => ({ ...(PRESETS.find(p => p.name === name) ?? INIT_PATCH) });
const off = { volume: 0, pan: 0, mute: false, solo: false, send: FADER_MIN };
const DEFAULTS: Saved = { tempo: 124, master: 0, sidechain: SIDECHAIN_DEFAULTS, reverb: REVERB_DEFAULTS, space: SPACE_DEFAULTS, tune: null, tuneMix: {}, tuneBuses: {}, channels: [
  { ...off, name: "Drums", source: { kind: "drums", kit: 0 }, block: "Coven house 1" },
  { ...off, name: "Bass", source: { kind: "synth", patch: preset("Acid bass") }, block: null },
  { ...off, name: "Melody", source: { kind: "synth", patch: preset("Fifths lead") }, block: null, volume: -6 },
] };
function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Saved> | null;
    if (s?.channels) return {
      ...structuredClone(DEFAULTS), ...s, channels: s.channels.map(c => ({ ...off, ...c })), // (saved before the sends: off)
      sidechain: { ...SIDECHAIN_DEFAULTS, ...s.sidechain }, reverb: { ...REVERB_DEFAULTS, ...s.reverb }, space: { ...SPACE_DEFAULTS, ...s.space }, tuneBuses: s.tuneBuses ?? {},
    };
  } catch { /* none */ }
  return structuredClone(DEFAULTS);
}
const saved = load();
let seq: Sequencer | null = null;
const save = () => {
  const t = playingTune();
  if (seq && t) {
    for (const c of seq.channels) { if (c.part !== null) saved.tuneMix[`${t.tune.folder}/${t.parts[c.part].part}`] = c.settings; }
    saved.tuneBuses[t.tune.folder] = { master: saved.master, reverb: saved.reverb, sidechain: saved.sidechain };
  } else if (seq) saved.channels = seq.channels.map(c => c.settings);
  try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* storage refused */ }
  mixButton();
};
/** The synth lab's saved patches (synth-lab.html keeps them on this browser). */
const LAB = "witch.synthLab";
function myPatches(): SynthPatch[] {
  try { return (JSON.parse(localStorage.getItem(LAB) ?? "null") as { mine?: SynthPatch[] } | null)?.mine ?? []; } catch { return []; }
}
/** A patch kept with the synth lab's own (read afresh, so a synth lab open in another tab loses nothing). */
function keepInLab(p: SynthPatch): void {
  try {
    const lab = (JSON.parse(localStorage.getItem(LAB) ?? "null") ?? {}) as { mine?: SynthPatch[] };
    lab.mine = [...(lab.mine ?? []).filter(m => m.name !== p.name), p];
    localStorage.setItem(LAB, JSON.stringify(lab));
  } catch { /* storage refused */ }
}
/** The same sound (a patch saved before a knob was added gets that knob's default). */
const samePatch = (a: SynthPatch, b: SynthPatch) => JSON.stringify({ ...INIT_PATCH, ...a }) === JSON.stringify({ ...INIT_PATCH, ...b });

// ---- starting: the sound needs a press first ----
let starting: Promise<Sequencer> | null = null;
function start(): Promise<Sequencer> {
  starting ??= (async () => {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    const kits = new DrumKitSamples(ctx), [{ blocks, problems }, found] = await Promise.all([loadMidiBlocks(), loadTunes()]);
    await kits.ready;
    tunes = found.tunes;
    await Promise.all(tunes.map(async t => { mixes.set(t.folder, await readMix(t.folder)); }));
    const s = new Sequencer(ctx, kits, blocks);
    s.tempo = saved.tempo; s.setMaster(saved.master);
    await s.start(); s.setSidechain(saved.sidechain); s.setReverb(saved.reverb); s.setSpace(spaceNow());
    seq = s;
    loadProblems = [...kits.problems.map(p => `Drum kits: ${p}`), ...problems.map(p => `MIDI: ${p}`), ...found.problems.map(p => `Tunes: ${p}`)];
    await buildChannels();
    $("#start").hidden = true;
    render(); requestAnimationFrame(meters);
    return s;
  })();
  return starting;
}

// ---- tunes (music/tunes/; rules/tunes.ts, rules/tunePlayer.ts) ----
let tunes: Tune[] = [], loadProblems: string[] = [];
/** The tune playing and its parts (a channel each, every section's), or null (the channels loop blocks). */
function playingTune(): { tune: Tune; parts: TuneChannel[] } | null {
  const c = saved.tune, tune = c && tunes.find(t => t.folder === c.folder);
  if (!tune || !c) return null;
  if (!sectionNames(tune).includes(c.section)) c.section = sectionNames(tune)[0]; // (a section since renamed or gone)
  return { tune, parts: tuneChannels(tune) };
}
const sameSource = (a: Source, b: Source) => a.kind === b.kind && (a.kind === "drums" ? a.kit === (b as typeof a).kit : samePatch(a.patch, (b as typeof a).patch));
/** The sound a part's file names: "kitA" a drum kit; else a synth patch by name (the synth lab's saved ones, then the presets;
 *  capitals don't matter); missing, the init patch under that name. */
function partSource(patch: string): { source: Source; missing: boolean } {
  const kit = /^kit\s*([a-p])$/i.exec(patch);
  if (kit) return { source: { kind: "drums", kit: kit[1].toUpperCase().charCodeAt(0) - 65 }, missing: false };
  const find = (list: SynthPatch[]) => list.find(p => p.name.toLowerCase() === patch.toLowerCase());
  const found = find(myPatches()) ?? find(PRESETS);
  return { source: { kind: "synth", patch: { ...(found ?? INIT_PATCH), name: found?.name ?? patch } }, missing: !found };
}
/** A part's channel: its mix as last left, its sound the file's patch unless you changed or edited it here. */
function partSettings(folder: string, p: TunePart): { settings: ChannelSettings; missing: boolean } { // (p: the part's sound's file)
  const kept = saved.tuneMix[`${folder}/${p.part}`] ?? mixes.get(folder)?.parts[p.part], { source, missing } = partSource(p.patch);
  const stand = { kind: "synth" as const, patch: { ...INIT_PATCH, name: p.patch } }; // (what a missing patch plays)
  const own = kept && !sameSource(kept.source, source) && !sameSource(kept.source, stand); // (changed or edited here: kept)
  const settings = { ...off, ...kept, name: kept?.name ?? p.part, block: null, source: own ? kept.source : source };
  return { settings, missing: missing && !own };
}
/** The channels made afresh: a tune's parts, or the loose channels. */
async function buildChannels(): Promise<void> {
  const s = seq!;
  s.stop(); closeEditor();
  for (const c of [...s.channels]) s.removeChannel(c);
  const t = playingTune(), missing: string[] = [];
  if (t) {
    for (const [i, p] of t.parts.entries()) {
      const made = partSettings(t.tune.folder, p.sound);
      if (made.missing) missing.push(`Tunes: ${p.sound.file}: no synth patch called "${p.sound.patch}" in the synth lab or the presets: playing the Init patch. Save one with that name in the synth lab, then reload.`);
      const ch = await s.addChannel(made.settings); ch.part = i;
    }
    const file = (f: TunePart) => ({ barsPer: f.play.barsPer, variations: f.play.variations });
    s.setTune(t.parts.map((p, i) => ({ pitched: s.channels[i].settings.source.kind === "synth", everywhere: p.everywhere && file(p.everywhere),
      sections: Object.fromEntries(Object.entries(p.sections).map(([k, f]) => [k, file(f)])) })), t.parts[0]?.sound.play.barBeats ?? 4);
    s.plan!.intensity = saved.tune!.intensity; s.plan!.wantSection = saved.tune!.section;
    s.plan!.wantShift = saved.tune!.transpose ?? 0; s.plan!.wantMode = modeNamed(saved.tune!.mode ?? null); s.plan!.root = t.tune.key.root;
  } else {
    s.setTune(null);
    for (const c of saved.channels) await s.addChannel(c);
  }
  $("#problems").textContent = [...loadProblems, ...missing].join("\n");
  tuneBar(); render(); playButton();
}
function tuneBar(): void {
  const bar = $("#tuneBar"), c = saved.tune, t = playingTune();
  bar.hidden = !tunes.length;
  const pick = el("select", { "aria-label": "Tune" });
  pick.append(el("option", { value: "" }, "No tune: loose blocks"));
  for (const tune of tunes) pick.append(el("option", { value: tune.folder }, tune.folder));
  pick.value = t ? t.tune.folder : "";
  pick.addEventListener("change", () => {
    const tune = tunes.find(x => x.folder === pick.value);
    saved.tune = tune ? { folder: tune.folder, section: sectionNames(tune)[0], intensity: c?.intensity ?? 0.5, transpose: 0, mode: null } : null;
    if (tune) useBuses(saved.tuneBuses[tune.folder] ?? mixes.get(tune.folder) ?? null);
    save(); void buildChannels();
  });
  const tuneLabel = el("label", {}, "Tune "); tuneLabel.append(pick);
  const parts: HTMLElement[] = [tuneLabel];
  if (t && c) {
    const section = el("select", { "aria-label": "Section" });
    for (const k of sectionNames(t.tune)) section.append(el("option", { value: k }, k ? `Section ${k}` : "One section"));
    section.value = c.section;
    // (while playing, it comes in at the next 4-bar line: the composer, 2026-12-05)
    section.addEventListener("change", () => { c.section = section.value; save(); if (seq?.plan) seq.plan.wantSection = c.section; });
    const inten = fader("Intensity", c.intensity * 100, 0, 100, 1, v => `${Math.round(v)}%`, 50, v => { c.intensity = v / 100; if (seq?.plan) seq.plan.intensity = c.intensity; save(); });
    inten.classList.add("inline");
    // transposing and the mode, both from the next 4-bar line (drums never move)
    c.transpose ??= 0;
    const semis = el("input", { type: "number", min: "-12", max: "12", step: "1", "aria-label": "Transpose (semitones)" });
    semis.value = String(c.transpose);
    const setShift = (v: number) => { c.transpose = Math.max(-12, Math.min(12, Math.round(v) || 0)); semis.value = String(c.transpose); save(); if (seq?.plan) seq.plan.wantShift = c.transpose; };
    semis.addEventListener("change", () => setShift(Number(semis.value)));
    const down = el("button", { type: "button", title: "Down a semitone" }, "−"), up = el("button", { type: "button", title: "Up a semitone" }, "+");
    down.addEventListener("click", () => setShift(c.transpose - 1)); up.addEventListener("click", () => setShift(c.transpose + 1));
    const keyLabel = el("label", { title: "The pitched parts moved up or down, in semitones, at the next 4-bar line (drums don't move)" }, "Transpose "); keyLabel.append(down, semis, up);
    const mode = el("select", { "aria-label": "Mode" });
    mode.append(el("option", { value: "" }, "As written"));
    for (const family of ["Diatonic", "Harmonic minor"] as const) {
      const g = el("optgroup", { label: family });
      for (const m of MODES.filter(x => x.family === family)) g.append(el("option", { value: m.name }, `${NOTE_NAMES[t.tune.key.root]} ${m.name}`));
      mode.append(g);
    }
    mode.value = c.mode ?? "";
    mode.addEventListener("change", () => { c.mode = mode.value || null; save(); if (seq?.plan) seq.plan.wantMode = modeNamed(c.mode); });
    const modeLabel = el("label", { title: "The pitched parts' notes moved into this mode, on the tune's root (from its folder's name), at the next 4-bar line: a note outside it goes to the nearest note in it. Before transposing. Drums don't move." }, "Mode "); modeLabel.append(mode);
    parts.push(section, pending, inten, keyLabel, modeLabel, mixSave, mixNote);
  }
  bar.replaceChildren(...parts);
  mixButton();
}

// ---- a tune's mix, saved in its folder (tools/tuneMix.ts) ----
/** each tune's saved mix file (null: none yet) */
const mixes = new Map<string, TuneMix | null>();
const mixSave = el("button", { type: "button", title: "Write this tune's mix (every part's strip, the reverb, sidechain and master) to mix.json in its folder" }, "Save mix");
const mixNote = el("span", { class: "mixNote" });
/** The buses a tune brings (its own as last left here, or as saved), if any. */
function useBuses(b: Buses | null): void {
  if (!b || !seq) return;
  saved.master = b.master; saved.reverb = { ...REVERB_DEFAULTS, ...b.reverb }; saved.sidechain = { ...SIDECHAIN_DEFAULTS, ...b.sidechain };
  seq.setMaster(saved.master); seq.setReverb(saved.reverb); seq.setSidechain(saved.sidechain);
}
/** The playing tune's mix as it is now: the parts on the strips, over those it has kept here (any section), over the saved file's. */
function mixNow(folder: string): TuneMix {
  const parts = { ...mixes.get(folder)?.parts }, t = playingTune();
  for (const [k, v] of Object.entries(saved.tuneMix)) if (k.startsWith(`${folder}/`)) parts[k.slice(folder.length + 1)] = { ...v, block: null };
  if (t?.tune.folder === folder) for (const c of seq?.channels ?? []) if (c.part !== null) parts[t.parts[c.part].part] = { ...c.settings, block: null };
  return { master: saved.master, reverb: saved.reverb, sidechain: saved.sidechain, parts };
}
/** The same, whatever order the keys were written in. */
const sameMix = (a: unknown, b: unknown): boolean => {
  const norm = (v: unknown): unknown => Array.isArray(v) ? v.map(norm) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y)).map(([k, x]) => [k, norm(x)])) : v;
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
};
function mixButton(): void {
  const t = playingTune();
  if (!t) return;
  const changed = !sameMix(mixNow(t.tune.folder), mixes.get(t.tune.folder) ?? null);
  mixSave.disabled = !changed; mixSave.classList.toggle("changed", changed);
  mixSave.textContent = changed ? "Save mix" : "Mix saved";
}
mixSave.addEventListener("click", () => void (async () => {
  const t = playingTune();
  if (!t) return;
  const mix = mixNow(t.tune.folder), failed = await writeMix(t.tune.folder, mix);
  mixNote.textContent = failed ?? "";
  if (!failed) mixes.set(t.tune.folder, structuredClone(mix));
  mixButton();
})());
/** While a new section waits for its 4-bar line: which is playing now, and when the new one comes in. */
const pending = el("span", { class: "mixNote" });
/** Per tune channel, what it's playing now ("variation 2 of 5"), shown under its name. */
const nowEls = new Map<Channel, HTMLElement>();

// ---- the strips ----
const sourceValue = (s: Source) => (s.kind === "drums" ? `kit:${s.kit}` : `patch:${s.patch.name}`);
function sourceSelect(ch: Channel): HTMLSelectElement {
  const sel = el("select", { "aria-label": "Sound" }), kits = kitsFound(drumKitFiles);
  const og = (label: string, opts: [string, string][]) => { if (!opts.length) return; const g = el("optgroup", { label }); for (const [v, t] of opts) g.append(el("option", { value: v }, t)); sel.append(g); };
  og("Drum kits", (kits.length ? kits : [0]).map(k => [`kit:${k}`, `Drum kit ${letter(k)}`]));
  const mine = myPatches(), names = new Set([...PRESETS, ...mine].map(p => p.name));
  og("Synth presets", PRESETS.map(p => [`preset:${p.name}`, p.name]));
  og("Saved in the synth lab", mine.map(p => [`mine:${p.name}`, p.name]));
  const cur = ch.settings.source;
  // (a patch edited here no longer matches its preset: shown as the channel's own, "(edited)")
  const isMine = cur.kind === "synth" && mine.some(p => p.name === cur.patch.name && samePatch(p, cur.patch));
  const isPreset = cur.kind === "synth" && !isMine && PRESETS.some(p => p.name === cur.patch.name && samePatch(p, cur.patch));
  if (cur.kind === "synth" && !isMine && !isPreset) og("This channel's", [[`patch:${cur.patch.name}`, names.has(cur.patch.name) ? `${cur.patch.name} (edited)` : cur.patch.name]]);
  sel.value = cur.kind === "drums" ? sourceValue(cur) : isMine ? `mine:${cur.patch.name}` : isPreset ? `preset:${cur.patch.name}` : sourceValue(cur);
  sel.addEventListener("change", () => {
    const [kind, rest] = [sel.value.slice(0, sel.value.indexOf(":")), sel.value.slice(sel.value.indexOf(":") + 1)];
    const patch = kind === "preset" ? PRESETS.find(p => p.name === rest) : kind === "mine" ? mine.find(p => p.name === rest) : null;
    const source: Source = kind === "kit" ? { kind: "drums", kit: Number(rest) } : { kind: "synth", patch: { ...(patch ?? INIT_PATCH) } };
    if (kind !== "patch") void edit(ch, { source });
  });
  return sel;
}
function fader(label: string, value: number, min: number, max: number, step: number, show: (v: number) => string, reset: number, set: (v: number) => void): HTMLElement {
  const wrap = el("label", {}, label), r = el("input", { type: "range", min: String(min), max: String(max), step: String(step) }), val = el("span", { class: "val" });
  const paint = (v: number) => { r.value = String(v); val.textContent = show(v); };
  r.addEventListener("input", () => { paint(Number(r.value)); set(Number(r.value)); });
  r.addEventListener("mousedown", e => { if (e.altKey || e.shiftKey) { e.preventDefault(); paint(reset); set(reset); } });
  paint(value); wrap.append(r, val);
  return wrap;
}
const dbText = (v: number) => (v <= FADER_MIN ? "−∞ dB" : `${v > 0 ? "+" : ""}${v.toFixed(1)} dB`);
const panText = (v: number) => (Math.abs(v) < 0.005 ? "centre" : `${Math.round(Math.abs(v) * 100)}% ${v < 0 ? "left" : "right"}`);
const meterEls = new Map<Channel | "master" | "reverb", HTMLElement>();

async function edit(ch: Channel, change: Partial<ChannelSettings>): Promise<void> {
  await seq!.change(ch, { ...ch.settings, ...change }); save();
  if ("solo" in change || "mute" in change) render();
  if ("source" in change) {
    soon();
    if (editing === ch) { if (ch.settings.source.kind === "synth") refreshEditor(); else closeEditor(); }
    if (ch.part !== null && seq!.plan) seq!.plan.parts[ch.part].pitched = ch.settings.source.kind === "synth"; // (drums don't change key)
  }
}
let later: ReturnType<typeof setTimeout> | undefined;
/** The strips redrawn shortly (a patch's knob dragged: its label "(edited)", once, not every step). */
const soon = () => { clearTimeout(later); later = setTimeout(render, 200); };

// ---- the patch editor (the composer, 2026-12-04: "a button next to the patch to 'edit patch' so we can do as much of the
// balancing by editing synth patches instead of in the mixer"): the synth lab's knobs, on the channel's own patch, live ----
let editing: Channel | null = null, refreshEditor = () => {};
const patchOf = (ch: Channel): SynthPatch => (ch.settings.source.kind === "synth" ? ch.settings.source.patch : INIT_PATCH);
function openEditor(ch: Channel): void {
  editing = ch;
  const panels = $("#editorPanels"); panels.replaceChildren();
  refreshEditor = patchEditor(panels, () => patchOf(ch), p => void edit(ch, { source: { kind: "synth", patch: p } }));
  $("#editorTitle").textContent = `${ch.settings.name}: ${patchOf(ch).name}`;
  $("#editor").hidden = false; document.body.classList.add("editing");
}
function closeEditor(): void { editing = null; $("#editor").hidden = true; document.body.classList.remove("editing"); }
$("#editorClose").addEventListener("click", closeEditor);
$("#editorSave").addEventListener("click", () => {
  const ch = editing;
  if (!ch) return;
  const name = prompt("Save this patch to the synth lab as:", patchOf(ch).name)?.trim();
  if (!name) return;
  const p = { ...patchOf(ch), name };
  keepInLab(p);
  void edit(ch, { source: { kind: "synth", patch: p } }).then(() => { $("#editorTitle").textContent = `${ch.settings.name}: ${name}`; render(); });
});
function strip(ch: Channel): HTMLElement {
  const s = ch.settings, box = el("section", { class: "strip" });
  const name = el("input", { type: "text", value: s.name, "aria-label": "Channel name" });
  name.addEventListener("change", () => void edit(ch, { name: name.value.trim() || s.name }));
  const t = playingTune(), part = t && ch.part !== null ? t.parts[ch.part] : null;
  let block: HTMLElement;
  if (part) { // (a tune's part: its file, and what it's playing now)
    const now = el("span", { class: "now" }, ""), files = [...(part.everywhere ? [["every section", part.everywhere] as const] : []), ...Object.entries(part.sections).map(([k, f]) => [`section ${k}`, f] as const)];
    const said = files.map(([where, f]) => `${where}: ${f.play.variations.length} × ${f.play.barsPer} bars`);
    block = el("div", { class: "part", title: files.map(([, f]) => f.file).join("\n") }, said.join(" · "));
    block.append(now); nowEls.set(ch, now);
  } else {
    const sel = el("select", { "aria-label": "MIDI block" });
    sel.append(el("option", { value: "" }, "— no block —"));
    for (const n of [...seq!.blocks.keys()].sort()) { const b = seq!.blocks.get(n)!; sel.append(el("option", { value: n }, `${n} (${b.bars} bar${b.bars === 1 ? "" : "s"})`)); }
    sel.value = s.block && seq!.blocks.has(s.block) ? s.block : "";
    sel.addEventListener("change", () => void edit(ch, { block: sel.value || null }));
    block = sel;
  }
  const mute = el("button", { type: "button", class: `m${s.mute ? " on" : ""}` }, "M"), solo = el("button", { type: "button", class: `s${s.solo ? " on" : ""}` }, "S");
  mute.addEventListener("click", () => void edit(ch, { mute: !ch.settings.mute }));
  solo.addEventListener("click", () => void edit(ch, { solo: !ch.settings.solo }));
  const meter = el("div", { class: "meter" }); meter.append(el("i")); meterEls.set(ch, meter);
  const remove = el("button", { type: "button", class: "remove" }, "Remove channel");
  remove.addEventListener("click", () => { if (editing === ch) closeEditor(); seq!.removeChannel(ch); save(); render(); });
  const source = el("div", { class: "source" }), sel = sourceSelect(ch);
  source.append(sel);
  if (s.source.kind === "synth") {
    const ed = el("button", { type: "button", class: `ed${editing === ch ? " on" : ""}`, title: "Edit this channel's patch: the synth lab's knobs, live" }, "Edit patch");
    ed.addEventListener("click", () => { if (editing === ch) closeEditor(); else openEditor(ch); render(); });
    source.append(ed);
  }
  const row = el("div", { class: "row" }); row.append(mute, solo);
  box.append(name, source, block,
    fader("Volume", s.volume, FADER_MIN, FADER_MAX, 0.5, dbText, 0, v => void edit(ch, { volume: v })),
    fader("Pan", s.pan, -1, 1, 0.01, panText, 0, v => void edit(ch, { pan: v })),
    fader("Reverb send", s.send, FADER_MIN, FADER_MAX, 0.5, dbText, 0, v => void edit(ch, { send: v })), row, meter);
  if (!part) box.append(remove); // (a tune's channels come from its files)
  return box;
}
const toggle = (cls: string, text: string, on: boolean, flip: () => void, title = "") => {
  const b = el("button", { type: "button", class: `${cls}${on ? " on" : ""}`, title }, text);
  b.addEventListener("click", flip);
  return b;
};
function reverbStrip(): HTMLElement {
  const r = saved.reverb, box = el("section", { class: "strip bus" });
  const set = (change: Partial<ReverbSettings>, redraw = false) => { saved.reverb = { ...saved.reverb, ...change }; seq!.setReverb(saved.reverb); save(); if (redraw) render(); };
  let wait: ReturnType<typeof setTimeout> | undefined; // (a new hall once the slider rests, not one a pixel)
  const decay = fader("Decay", r.decay, REVERB.decayMin, REVERB.decayMax, 0.05, v => `${v.toFixed(2)} s`, REVERB.decay, v => { clearTimeout(wait); wait = setTimeout(() => set({ decay: v }), 150); });
  const row = el("div", { class: "row" });
  row.append(toggle("m", "M", r.mute, () => set({ mute: !saved.reverb.mute }, true)), toggle("s", "S", r.solo, () => set({ solo: !saved.reverb.solo }, true)));
  const pump = toggle("p", "Pumps with the kick", r.pump, () => set({ pump: !saved.reverb.pump }, true), "On: the reverb goes through the sidechain bus. Off: straight to the master.");
  const meter = el("div", { class: "meter" }); meter.append(el("i")); meterEls.set("reverb", meter);
  box.append(el("strong", {}, "Hall reverb"), el("span", { class: "note" }, "Wide, 200 Hz low cut, a gentle pitch wobble going in"), decay,
    fader("Volume", r.volume, FADER_MIN, FADER_MAX, 0.5, dbText, 0, v => set({ volume: v })), pump, row, meter);
  return box;
}
function sidechainStrip(): HTMLElement {
  const c = saved.sidechain, box = el("section", { class: "strip bus" });
  const set = (change: Partial<SidechainSettings>) => { saved.sidechain = { ...saved.sidechain, ...change }; seq!.setSidechain(saved.sidechain); save(); };
  const gr = el("div", { class: "meter gr", title: "How much it's turning down" }); gr.append(el("i"));
  const grText = el("span", { class: "val", id: "grText" }, "0.0 dB");
  box.append(el("strong", {}, "Sidechain"), el("span", { class: "note" }, "The synth channels (and the reverb) duck under the kicks, drum slots A and B: by the amount, while a kick is over the threshold (kit A's peak at about −14 and −10 dBFS), then back up over the release"),
    fader("Amount", c.amount * 100, 0, 100, 1, v => `${Math.round(v)}%`, SIDECHAIN.amount * 100, v => set({ amount: v / 100 })),
    fader("Threshold", c.threshold, SIDECHAIN.thresholdMin, SIDECHAIN.thresholdMax, 0.5, v => `${v.toFixed(1)} dBFS`, SIDECHAIN.threshold, v => set({ threshold: v })),
    fader("Release", c.release * 1000, SIDECHAIN.releaseMin * 1000, SIDECHAIN.releaseMax * 1000, 5, v => `${Math.round(v)} ms`, SIDECHAIN.release * 1000, v => set({ release: v / 1000 })),
    el("label", {}, "Turning down"), gr, grText);
  return box;
}
// ---- the space (sequencerSpace.ts): distance and the binaural panner, after the master fader ----
/** The distance slider: 0-1000 across 10 m to 3 km, evenly by doubling. */
let fading = 0;
/** What the space stage plays: the pad's place, the binaural mix only as far as the pad is out of its middle zone. */
function spaceNow(): SpaceSettings {
  const sp = saved.space, p = sp.pad ?? toPad(sp.distance, sp.direction), { distance, direction, around } = fromPad(p.x, p.y);
  return { distance, direction, binaural: sp.binaural * around };
}
function spaceStrip(): HTMLElement {
  const sp = saved.space, box = el("section", { class: "strip bus" });
  const set = (change: Partial<SavedSpace>) => { saved.space = { ...saved.space, ...change }; seq!.setSpace(spaceNow()); save(); };
  const mix = fader("Binaural mix", sp.binaural * 100, 0, 100, 1, v => `${Math.round(v)}%`, 0, v => { cancelAnimationFrame(fading); set({ binaural: v / 100 }); });
  // "when it comes onscreen the mix fades from 100% to 0%" (the composer, 2026-12-05): a second's fade, the slider following
  const onScreen = toggle("p", "On screen", sp.binaural === 0, () => {
    const from = saved.space.binaural, to = from > 0 ? 0 : 1, t0 = performance.now(), r = mix.querySelector("input")!, v = mix.querySelector(".val")!;
    onScreen.classList.toggle("on", to === 0);
    cancelAnimationFrame(fading);
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 1000), b = from + (to - from) * k;
      set({ binaural: b }); r.value = String(b * 100); v.textContent = `${Math.round(b * 100)}%`;
      if (k < 1) fading = requestAnimationFrame(step);
    };
    step();
  }, "On screen: the music as mixed (binaural 0%). Off screen: heard through the binaural panner (100%). Fades over a second.");
  const pad = spacePad(sp.pad ?? toPad(sp.distance, sp.direction), p => { const f = fromPad(p.x, p.y); set({ pad: p, distance: f.distance, direction: f.direction }); });
  box.append(el("strong", {}, "Space"), el("span", { class: "note" }, "Where the music is heard from (drag the dot; the middle is the music as mixed): its distance (level, air, reverb) and direction (the binaural panner: headphones)"),
    pad, mix, onScreen);
  return box;
}
function masterStrip(): HTMLElement {
  const box = el("section", { class: "strip master" });
  const meter = el("div", { class: "meter" }); meter.append(el("i")); meterEls.set("master", meter);
  const clip = el("div", { class: "clip", id: "clip", title: "Click to clear" }, "no clipping");
  clip.addEventListener("click", () => { clip.classList.remove("on"); clip.textContent = "no clipping"; });
  box.append(el("strong", {}, "Master"), fader("Volume", saved.master, FADER_MIN, FADER_MAX, 0.5, dbText, 0, v => { saved.master = v; seq!.setMaster(v); save(); }), meter, clip);
  return box;
}
function render(): void {
  if (!seq) return;
  meterEls.clear(); nowEls.clear();
  const tune = playingTune() !== null;
  $("#addDrums").hidden = tune; $("#addSynth").hidden = tune; // (a tune's channels are its parts)
  $("#strips").replaceChildren(...seq.channels.map(strip), reverbStrip(), sidechainStrip(), masterStrip(), spaceStrip());
}

// ---- meters and the position ----
const buf = new Float32Array(1024);
function meters(): void {
  if (!seq) return;
  const width = (p: number) => `${Math.max(0, Math.min(100, ((20 * Math.log10(Math.max(p, 1e-6)) + 60) / 66) * 100))}%`;
  for (const [k, m] of meterEls) {
    const p = peakOf(k === "master" ? seq.masterMeter : k === "reverb" ? seq.reverb.meter : k.meter, buf);
    (m.firstChild as HTMLElement).style.width = width(p);
    if (k === "master" && p > 1) { const c = $("#clip"); c.classList.add("on"); c.textContent = `clipped (${(20 * Math.log10(p)).toFixed(1)} dB over)`; }
  }
  const gr = seq.sidechain.reduction, grEl = document.querySelector<HTMLElement>(".gr i"), grText = document.querySelector("#grText");
  if (grEl) grEl.style.width = `${Math.min(100, (gr / 30) * 100)}%`;
  if (grText) grText.textContent = `${gr > 0.05 ? "−" : ""}${gr.toFixed(1)} dB`;
  const beat = seq.playing ? Math.max(0, seq.beatAt()) : 0, plan = seq.plan;
  const at = barAndBeat(beat, plan?.barBeats ?? 4);
  $("#pos").textContent = `Bar ${at.bar} · ${at.beat}`;
  const want = saved.tune?.section, playingSection = plan && seq.playing ? plan.sectionAt(at.bar - 1) : want;
  const wait = plan && want !== undefined && playingSection !== want ? `section ${playingSection} playing: ${want} from bar ${Math.floor((at.bar - 1) / TUNE.switchEvery + 1) * TUNE.switchEvery + 1}` : "";
  if (pending.textContent !== wait) pending.textContent = wait;
  for (const [ch, e] of nowEls) {
    if (ch.part === null || !plan) continue;
    const n = plan.countAt(ch.part, at.bar - 1), v = plan.variationAt(ch.part, at.bar - 1);
    const text = !seq.playing ? "" : !n ? "not in this section" : v < 0 ? "resting" : `playing ${v + 1} of ${n}`;
    if (e.textContent !== text) { e.textContent = text; e.classList.remove("flash"); void e.offsetWidth; e.classList.add("flash"); }
  }
  requestAnimationFrame(meters);
}

// ---- the transport and adding channels ----
async function playStop(): Promise<void> {
  const s = await start();
  if (s.playing) s.stop(); else { if (s.ctx instanceof AudioContext) await s.ctx.resume(); s.play(); }
  playButton();
}
function playButton(): void { const on = !!seq?.playing; $("#play").classList.toggle("on", on); $("#play").textContent = on ? "■ Stop" : "▶ Play"; }
const tempo = $<HTMLInputElement>("#tempo");
tempo.value = String(saved.tempo);
tempo.addEventListener("change", () => { const v = Math.min(300, Math.max(20, Number(tempo.value) || 124)); tempo.value = String(v); saved.tempo = v; seq?.setTempo(v); save(); });
$("#play").addEventListener("click", () => void playStop());
window.addEventListener("keydown", e => { if (e.code === "Space" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) { e.preventDefault(); void playStop(); } });
const add = async (settings: ChannelSettings) => { const s = await start(); await s.addChannel(settings); save(); render(); };
$("#addDrums").addEventListener("click", () => void add({ ...off, name: "Drums", source: { kind: "drums", kit: 0 }, block: null }));
$("#addSynth").addEventListener("click", () => void add({ ...off, name: "Synth", source: { kind: "synth", patch: { ...INIT_PATCH } }, block: null, volume: -6 }));
$("#start").addEventListener("click", () => void start());
