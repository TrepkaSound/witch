// The synth's knobs (controls.ts GROUPS), a panel a group: drawn by the synth lab (page.ts) and by the sequencer's patch editor
// (sequencerLab/page.ts; the composer, 2026-12-04: "a button next to the patch to 'edit patch' so we can do as much of the
// balancing by editing synth patches instead of in the mixer"). Option- or shift-click (or double-click) a slider resets it.
import { INIT_PATCH, type SynthPatch } from "../platform/audio/monosynth";
import { GROUPS, toPos, toValue, type Control } from "./controls";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text) e.textContent = text;
  return e;
};

/** The panels drawn into `host`, reading the patch from `get` and handing a changed one to `set`. Returns a refresh, for when
 *  the patch changes from outside (a preset loaded). */
export function patchEditor(host: HTMLElement, get: () => SynthPatch, set: (p: SynthPatch) => void): () => void {
  const inputs: (() => void)[] = [];
  const refresh = () => { for (const r of inputs) r(); }; // (all: a switch greys out the knobs it governs)
  const change = (key: Control["key"], value: unknown) => { set({ ...get(), [key]: value }); refresh(); };
  function control(c: Control): HTMLElement {
    const row = el("label", { class: "row" }), val = el("span", { class: "val" }), now = () => get()[c.key];
    row.append(el("span", { class: "name" }, c.label));
    if (c.kind === "range") {
      const r = el("input", { type: "range", min: "0", max: "1000" });
      inputs.push(() => {
        const v = now() as number; r.value = String(toPos(c, v)); val.textContent = `${v.toFixed(c.digits ?? 2)}${c.unit ? " " + c.unit : ""}`;
        const off = c.enabledBy !== undefined && !get()[c.enabledBy]; r.disabled = off; row.classList.toggle("off", off);
      });
      r.addEventListener("input", () => change(c.key, toValue(c, Number(r.value))));
      // back to the default (the init patch's): option- or shift-click (the composer, 2026-12-03), or a double-click
      r.addEventListener("mousedown", e => { if (e.altKey || e.shiftKey) { e.preventDefault(); change(c.key, INIT_PATCH[c.key]); } });
      r.addEventListener("dblclick", () => change(c.key, INIT_PATCH[c.key]));
      row.append(r, val);
    } else if (c.kind === "choice") {
      const box = el("span", { class: "choice" });
      const buttons = c.options.map(o => { const b = el("button", { type: "button" }, String(o)); b.addEventListener("click", e => { e.preventDefault(); change(c.key, o); }); box.append(b); return b; });
      row.append(box);
      inputs.push(() => buttons.forEach((b, i) => b.classList.toggle("on", c.options[i] === now())));
    } else {
      const t = el("input", { type: "checkbox" });
      t.addEventListener("change", () => change(c.key, t.checked));
      row.append(t); inputs.push(() => { t.checked = !!now(); });
    }
    return row;
  }
  for (const g of GROUPS) { const box = el("section", { class: "panel" }); box.append(el("h2", {}, g.title), ...g.controls.map(control)); host.append(box); }
  refresh();
  return refresh;
}
