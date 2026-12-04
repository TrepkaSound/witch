// The synth lab (synth-lab.html; docs/notes/synth-lab.md; the composer, 2026-12-03): the monosynth (platform/audio/monosynth.ts)
// with a knob for every setting, played from the on-screen keys, the computer's keyboard or a MIDI keyboard (Web MIDI: Chrome,
// Edge, Firefox; not Safari). Patches start from the presets, are remembered on this browser, and copy out as JSON.
import { INIT_PATCH, Monosynth, type SynthPatch } from "../platform/audio/monosynth";
import { GROUPS, toPos, toValue, type Control } from "./controls";
import { PRESETS } from "./presets";

const STORE = "witch.synthLab";
const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text) e.textContent = text;
  return e;
};

interface Saved { patch: SynthPatch; mine: SynthPatch[] }
function load(): Saved {
  try { const s = JSON.parse(localStorage.getItem(STORE) ?? "null") as Saved | null; if (s?.patch) return { patch: { ...INIT_PATCH, ...s.patch }, mine: s.mine ?? [] }; } catch { /* none */ }
  return { patch: { ...INIT_PATCH }, mine: [] };
}
const saved = load();
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch { /* storage refused */ } };

let synth: Monosynth | null = null;
let starting: Promise<Monosynth> | null = null;
/** The sound, made at the first press (browsers keep audio off till then). */
function sound(): Promise<Monosynth> {
  starting ??= (async () => {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    const s = new Monosynth(ctx);
    s.patch = saved.patch;
    await s.start();
    synth = s; $("#start").hidden = true;
    requestAnimationFrame(drawScope);
    return s;
  })();
  return starting;
}
const play = (note: number, vel = 0.8) => { void sound().then(s => { s.noteOn(note, vel); keyLit(note, true); }); };
const stop = (note: number) => { synth?.noteOff(note); keyLit(note, false); };

// ---- the knobs ----
const inputs = new Map<string, () => void>();
function setPatch(p: SynthPatch): void {
  saved.patch = { ...p }; save();
  synth?.setPatch(saved.patch);
  for (const refresh of inputs.values()) refresh();
}
function change(key: Control["key"], value: unknown): void {
  saved.patch = { ...saved.patch, [key]: value }; save();
  synth?.setPatch(saved.patch);
  for (const refresh of inputs.values()) refresh(); // (all: a switch greys out the knobs it governs)
}
function control(c: Control): HTMLElement {
  const row = el("label", { class: "row" }), name = el("span", { class: "name" }, c.label), val = el("span", { class: "val" });
  row.append(name);
  const get = () => saved.patch[c.key];
  if (c.kind === "range") {
    const r = el("input", { type: "range", min: "0", max: "1000" });
    const show = () => {
      const v = get() as number; r.value = String(toPos(c, v)); val.textContent = `${v.toFixed(c.digits ?? 2)}${c.unit ? " " + c.unit : ""}`;
      const off = c.enabledBy !== undefined && !saved.patch[c.enabledBy]; r.disabled = off; row.classList.toggle("off", off);
    };
    r.addEventListener("input", () => change(c.key, toValue(c, Number(r.value))));
    // back to the default (the init patch's): option- or shift-click (the composer, 2026-12-03), or a double-click
    r.addEventListener("mousedown", e => { if (e.altKey || e.shiftKey) { e.preventDefault(); change(c.key, INIT_PATCH[c.key]); } });
    r.addEventListener("dblclick", () => change(c.key, INIT_PATCH[c.key]));
    row.append(r, val); inputs.set(c.key, show); show();
  } else if (c.kind === "choice") {
    const box = el("span", { class: "choice" });
    const buttons = c.options.map(o => { const b = el("button", { type: "button" }, String(o)); b.addEventListener("click", e => { e.preventDefault(); change(c.key, o); }); box.append(b); return b; });
    row.append(box);
    inputs.set(c.key, () => buttons.forEach((b, i) => b.classList.toggle("on", c.options[i] === get())));
    inputs.get(c.key)!();
  } else {
    const t = el("input", { type: "checkbox" });
    t.addEventListener("change", () => change(c.key, t.checked));
    row.append(t); inputs.set(c.key, () => { t.checked = !!get(); }); inputs.get(c.key)!();
  }
  return row;
}
function buildPanels(): void {
  const host = $("#panels");
  for (const g of GROUPS) { const box = el("section", { class: "panel" }); box.append(el("h2", {}, g.title), ...g.controls.map(control)); host.append(box); }
}

// ---- patches ----
function buildPatches(): void {
  const pick = $<HTMLSelectElement>("#preset");
  const fill = () => {
    pick.replaceChildren(el("option", { value: "" }, "Load a patch…"));
    const group = (label: string, list: SynthPatch[], tag: string) => { if (!list.length) return; const og = el("optgroup", { label }); list.forEach((p, i) => og.append(el("option", { value: `${tag}${i}` }, p.name))); pick.append(og); };
    group("Presets", PRESETS, "p"); group("Saved on this browser", saved.mine, "m");
  };
  fill();
  pick.addEventListener("change", () => { const v = pick.value, list = v[0] === "p" ? PRESETS : saved.mine, p = list[Number(v.slice(1))]; if (p) setPatch(p); pick.value = ""; });
  $("#save").addEventListener("click", () => {
    const name = prompt("Name this patch:", saved.patch.name)?.trim();
    if (!name) return;
    const p = { ...saved.patch, name };
    saved.mine = [...saved.mine.filter(m => m.name !== name), p]; setPatch(p); fill();
  });
  $("#copy").addEventListener("click", () => { void navigator.clipboard.writeText(JSON.stringify(saved.patch, null, 2)).then(() => flash("Patch copied as JSON")); });
  $("#paste").addEventListener("click", () => {
    const t = prompt("Paste a patch's JSON:");
    if (!t) return;
    try { setPatch({ ...INIT_PATCH, ...(JSON.parse(t) as Partial<SynthPatch>) }); flash("Patch loaded"); } catch { flash("That isn't a patch's JSON"); }
  });
  $("#panic").addEventListener("click", () => { synth?.allOff(); document.querySelectorAll(".key.on").forEach(k => k.classList.remove("on")); });
}
function flash(text: string): void { const f = $("#flash"); f.textContent = text; f.classList.add("show"); setTimeout(() => f.classList.remove("show"), 1600); }

// ---- the keyboard: on screen (six octaves, C1 to C7), the computer's, and MIDI ----
const LOW = 24, HIGH = 96;
/** a black key's width, against a white key's ("only a little narrower than the white keys", the composer, 2026-12-03) */
const BLACK_WIDTH = 0.72;
let base = 48; // (the computer keys' lowest C: C3)
const KEYS = "awsedftgyhujkolp;'";
const keyEls = new Map<number, HTMLElement>();
const isBlack = (n: number) => [1, 3, 6, 8, 10].includes(n % 12);
function keyLit(note: number, on: boolean): void { keyEls.get(note)?.classList.toggle("on", on); }
function buildKeys(): void {
  const host = $("#keys");
  const whites = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter(n => !isBlack(n)).length, w = 100 / whites;
  let whitesBefore = 0;
  for (let n = LOW; n <= HIGH; n++) {
    const black = isBlack(n), k = el("div", { class: `key ${black ? "black" : "white"}` });
    if (black) Object.assign(k.style, { left: `${whitesBefore * w - (w * BLACK_WIDTH) / 2}%`, width: `${w * BLACK_WIDTH}%` });
    else whitesBefore++;
    if (n % 12 === 0) k.append(el("span", {}, `C${n / 12 - 1}`));
    k.addEventListener("pointerdown", e => { k.setPointerCapture(e.pointerId); play(n); });
    k.addEventListener("pointerup", () => stop(n)); k.addEventListener("pointercancel", () => stop(n));
    host.append(k); keyEls.set(n, k);
  }
  showComputerKeys();
}
/** The computer keys' reach marked on the keyboard. */
function showComputerKeys(): void {
  for (const [n, k] of keyEls) k.classList.toggle("kb", n >= base && n < base + KEYS.length);
  $("#octave").textContent = `Computer keys from C${base / 12 - 1} (marked) · Z / X: octave down / up`;
}
function computerKeys(): void {
  const down = new Map<string, number>();
  window.addEventListener("keydown", e => {
    if (e.repeat || e.metaKey || e.ctrlKey || (e.target as HTMLElement).tagName === "INPUT" && (e.target as HTMLInputElement).type !== "range") return;
    const k = e.key.toLowerCase();
    if (k === "z" || k === "x") { base = Math.min(HIGH - 24, Math.max(LOW, base + (k === "z" ? -12 : 12))); showComputerKeys(); return; }
    const i = KEYS.indexOf(k);
    if (i < 0) return;
    e.preventDefault(); const n = base + i; down.set(k, n); play(n);
  });
  window.addEventListener("keyup", e => { const k = e.key.toLowerCase(), n = down.get(k); if (n !== undefined) { down.delete(k); stop(n); } });
  window.addEventListener("blur", () => { for (const n of down.values()) stop(n); down.clear(); });
}
async function midi(): Promise<void> {
  const status = $("#midi");
  if (!navigator.requestMIDIAccess) { status.textContent = "MIDI keyboards: not in this browser (try Chrome)"; return; }
  try {
    const access = await navigator.requestMIDIAccess();
    const hook = () => {
      const names: string[] = [];
      access.inputs.forEach(input => { names.push(input.name ?? "MIDI input"); input.onmidimessage = onMidi; });
      status.textContent = names.length ? `MIDI: ${names.join(", ")}` : "MIDI: no keyboard connected";
    };
    hook(); access.onstatechange = hook;
  } catch { status.textContent = "MIDI keyboards: permission not given"; }
}
function onMidi(e: MIDIMessageEvent): void {
  const d = e.data;
  if (!d || d.length < 2) return;
  const kind = d[0] & 0xf0, a = d[1], b = d[2] ?? 0;
  if (kind === 0x90 && b > 0) play(a, b / 127);
  else if (kind === 0x80 || kind === 0x90) stop(a);
  else if (kind === 0xe0) { void sound().then(s => s.setBend(((b << 7) | a) / 8192 - 1)); }
  else if (kind === 0xb0 && a === 1) synth?.setModWheel(b / 127);
  else if (kind === 0xb0 && (a === 123 || a === 120)) synth?.allOff();
}

// ---- the scope ----
let wave: Uint8Array<ArrayBuffer> | null = null;
function drawScope(): void {
  const c = $<HTMLCanvasElement>("#scope"), g = c.getContext("2d"), a = synth?.analyser;
  if (!g || !a) return;
  wave ??= new Uint8Array(a.fftSize);
  a.getByteTimeDomainData(wave);
  const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
  // (steady: start at a rising zero crossing)
  let s = 0; for (let i = 1; i < wave.length / 2; i++) if (wave[i - 1] < 128 && wave[i] >= 128) { s = i; break; }
  g.clearRect(0, 0, w, h); g.strokeStyle = "#c9a6ff"; g.lineWidth = 2 * devicePixelRatio; g.beginPath();
  const n = wave.length / 2;
  for (let i = 0; i < n; i++) { const x = (i / n) * w, y = (1 - wave[s + i] / 255) * h; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
  requestAnimationFrame(drawScope);
}

buildPanels(); buildPatches(); buildKeys(); computerKeys();
$("#start").addEventListener("click", () => { void sound(); });
void midi();
