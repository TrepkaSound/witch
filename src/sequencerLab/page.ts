// The sequencer dashboard (sequencer.html; docs/notes/sequencer.md; the composer, 2026-12-03: "very simple to start with, but
// enough to test playing midi blocks for drums, bass, melodies etc alongside each other, and a basic mixer for these channels"):
// transport, channel strips (source, block, volume, pan, reverb send, mute, solo, meter), the hall reverb's return, the sidechain
// bus (amount, release, how much it's turning down) and a master with a clip light. Remembered on this browser.
import { DrumKitSamples, drumKitFiles } from "../platform/audio/drumKits";
import { loadMidiBlocks } from "../platform/audio/midiBlocks";
import { INIT_PATCH, type SynthPatch } from "../platform/audio/monosynth";
import { Sequencer } from "../platform/audio/sequencer";
import { REVERB_DEFAULTS, SIDECHAIN_DEFAULTS, type ReverbSettings, type SidechainSettings } from "../platform/audio/sequencerBuses";
import { FADER_MAX, FADER_MIN, peakOf, type Channel, type ChannelSettings, type Source } from "../platform/audio/sequencerChannel";
import { kitsFound, letter } from "../rules/drumKits";
import { REVERB, SIDECHAIN } from "../rules/mixer";
import { barAndBeat } from "../rules/sequencer";
import { PRESETS } from "../synthLab/presets";

const STORE = "witch.sequencer";
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text) e.textContent = text;
  return e;
};

interface Saved { tempo: number; master: number; channels: ChannelSettings[]; sidechain: SidechainSettings; reverb: ReverbSettings }
const preset = (name: string) => ({ ...(PRESETS.find(p => p.name === name) ?? INIT_PATCH) });
const off = { volume: 0, pan: 0, mute: false, solo: false, send: FADER_MIN };
const DEFAULTS: Saved = { tempo: 124, master: 0, sidechain: SIDECHAIN_DEFAULTS, reverb: REVERB_DEFAULTS, channels: [
  { ...off, name: "Drums", source: { kind: "drums", kit: 0 }, block: "Coven house 1" },
  { ...off, name: "Bass", source: { kind: "synth", patch: preset("Acid bass") }, block: null },
  { ...off, name: "Melody", source: { kind: "synth", patch: preset("Fifths lead") }, block: null, volume: -6 },
] };
function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as Partial<Saved> | null;
    if (s?.channels) return {
      ...structuredClone(DEFAULTS), ...s, channels: s.channels.map(c => ({ ...off, ...c })), // (saved before the sends: off)
      sidechain: { ...SIDECHAIN_DEFAULTS, ...s.sidechain }, reverb: { ...REVERB_DEFAULTS, ...s.reverb },
    };
  } catch { /* none */ }
  return structuredClone(DEFAULTS);
}
const saved = load();
let seq: Sequencer | null = null;
const save = () => {
  if (seq) saved.channels = seq.channels.map(c => c.settings);
  try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* storage refused */ }
};
/** The synth lab's saved patches (synth-lab.html keeps them on this browser). */
function myPatches(): SynthPatch[] {
  try { return (JSON.parse(localStorage.getItem("witch.synthLab") ?? "null") as { mine?: SynthPatch[] } | null)?.mine ?? []; } catch { return []; }
}

// ---- starting: the sound needs a press first ----
let starting: Promise<Sequencer> | null = null;
function start(): Promise<Sequencer> {
  starting ??= (async () => {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    const kits = new DrumKitSamples(ctx), { blocks, problems } = await loadMidiBlocks();
    await kits.ready;
    const s = new Sequencer(ctx, kits, blocks);
    s.tempo = saved.tempo; s.setMaster(saved.master);
    await s.start(); s.setSidechain(saved.sidechain); s.setReverb(saved.reverb);
    for (const c of saved.channels) await s.addChannel(c);
    seq = s;
    $("#problems").textContent = [...kits.problems.map(p => `Drum kits: ${p}`), ...problems.map(p => `MIDI: ${p}`)].join("\n");
    $("#start").hidden = true;
    render(); requestAnimationFrame(meters);
    return s;
  })();
  return starting;
}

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
  if (cur.kind === "synth" && !names.has(cur.patch.name)) og("This channel's", [[`patch:${cur.patch.name}`, cur.patch.name]]);
  sel.value = cur.kind === "drums" ? sourceValue(cur) : (mine.some(p => p.name === cur.patch.name) ? `mine:${cur.patch.name}` : PRESETS.some(p => p.name === cur.patch.name) ? `preset:${cur.patch.name}` : sourceValue(cur));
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
}
function strip(ch: Channel): HTMLElement {
  const s = ch.settings, box = el("section", { class: "strip" });
  const name = el("input", { type: "text", value: s.name, "aria-label": "Channel name" });
  name.addEventListener("change", () => void edit(ch, { name: name.value.trim() || s.name }));
  const block = el("select", { "aria-label": "MIDI block" });
  block.append(el("option", { value: "" }, "— no block —"));
  for (const n of [...seq!.blocks.keys()].sort()) { const b = seq!.blocks.get(n)!; block.append(el("option", { value: n }, `${n} (${b.bars} bar${b.bars === 1 ? "" : "s"})`)); }
  block.value = s.block && seq!.blocks.has(s.block) ? s.block : "";
  block.addEventListener("change", () => void edit(ch, { block: block.value || null }));
  const mute = el("button", { type: "button", class: `m${s.mute ? " on" : ""}` }, "M"), solo = el("button", { type: "button", class: `s${s.solo ? " on" : ""}` }, "S");
  mute.addEventListener("click", () => void edit(ch, { mute: !ch.settings.mute }));
  solo.addEventListener("click", () => void edit(ch, { solo: !ch.settings.solo }));
  const meter = el("div", { class: "meter" }); meter.append(el("i")); meterEls.set(ch, meter);
  const remove = el("button", { type: "button", class: "remove" }, "Remove channel");
  remove.addEventListener("click", () => { seq!.removeChannel(ch); save(); render(); });
  const row = el("div", { class: "row" }); row.append(mute, solo);
  box.append(name, sourceSelect(ch), block,
    fader("Volume", s.volume, FADER_MIN, FADER_MAX, 0.5, dbText, 0, v => void edit(ch, { volume: v })),
    fader("Pan", s.pan, -1, 1, 0.01, panText, 0, v => void edit(ch, { pan: v })),
    fader("Reverb send", s.send, FADER_MIN, FADER_MAX, 0.5, dbText, 0, v => void edit(ch, { send: v })), row, meter, remove);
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
  box.append(el("strong", {}, "Sidechain"), el("span", { class: "note" }, "The synth channels (and the reverb) duck under the kicks, drum slots A and B"),
    fader("Amount", c.amount * 100, 0, 100, 1, v => `${Math.round(v)}%`, SIDECHAIN.amount * 100, v => set({ amount: v / 100 })),
    fader("Release", c.release * 1000, SIDECHAIN.releaseMin * 1000, SIDECHAIN.releaseMax * 1000, 5, v => `${Math.round(v)} ms`, SIDECHAIN.release * 1000, v => set({ release: v / 1000 })),
    el("label", {}, "Turning down"), gr, grText);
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
  meterEls.clear();
  $("#strips").replaceChildren(...seq.channels.map(strip), reverbStrip(), sidechainStrip(), masterStrip());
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
  const at = barAndBeat(seq.playing ? seq.beatAt() : 0);
  $("#pos").textContent = `Bar ${at.bar} · ${at.beat}`;
  requestAnimationFrame(meters);
}

// ---- the transport and adding channels ----
async function playStop(): Promise<void> {
  const s = await start();
  if (s.playing) s.stop(); else { if (s.ctx instanceof AudioContext) await s.ctx.resume(); s.play(); }
  $("#play").classList.toggle("on", s.playing); $("#play").textContent = s.playing ? "■ Stop" : "▶ Play";
}
const tempo = $<HTMLInputElement>("#tempo");
tempo.value = String(saved.tempo);
tempo.addEventListener("change", () => { const v = Math.min(300, Math.max(20, Number(tempo.value) || 124)); tempo.value = String(v); saved.tempo = v; seq?.setTempo(v); save(); });
$("#play").addEventListener("click", () => void playStop());
window.addEventListener("keydown", e => { if (e.code === "Space" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) { e.preventDefault(); void playStop(); } });
const add = async (settings: ChannelSettings) => { const s = await start(); await s.addChannel(settings); save(); render(); };
$("#addDrums").addEventListener("click", () => void add({ ...off, name: "Drums", source: { kind: "drums", kit: 0 }, block: null }));
$("#addSynth").addEventListener("click", () => void add({ ...off, name: "Synth", source: { kind: "synth", patch: { ...INIT_PATCH } }, block: null, volume: -6 }));
$("#start").addEventListener("click", () => void start());
