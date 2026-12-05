// The space pad on the sequencer's Space strip (rules/spacePad.ts the arithmetic; docs/notes/sequencer.md, Space): a circle,
// the listener in the middle facing up, the music a dot to drag. The middle zone is the music as mixed; rings mark distances.
// Double-click: back to the middle. Arrow keys nudge it.
import { distanceDb } from "../rules/airAbsorption";
import { fromPad, PAD, radiusOf } from "../rules/spacePad";

const NS = "http://www.w3.org/2000/svg";
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};
const RINGS: [number, string][] = [[30, "30 m"], [100, "100 m"], [300, "300 m"], [1000, "1 km"], [3000, "3 km"]];

export const placeText = (x: number, y: number): string => {
  const { distance, direction, around } = fromPad(x, y);
  if (around <= 0) return "In the middle: the music as mixed";
  const dir = Math.abs(direction) < 1 ? "ahead" : Math.abs(direction) > 179 ? "behind" : `${Math.round(Math.abs(direction))}° ${direction < 0 ? "left" : "right"}`;
  const far = distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(2)} km`;
  return `${far} ${dir} · ${distanceDb(distance).toFixed(1)} dB`;
};

/** The pad at `start`; `onMove` hears each new point (x right, y ahead, within the unit circle). */
export function spacePad(start: { x: number; y: number }, onMove: (p: { x: number; y: number }) => void): HTMLElement {
  const wrap = document.createElement("div"); wrap.className = "spacePad";
  const pad = svg("svg", { viewBox: "-1.12 -1.12 2.24 2.24", tabindex: 0, role: "slider", "aria-label": "Where the music is: drag the dot" });
  pad.append(svg("circle", { cx: 0, cy: 0, r: 1, class: "rim" }));
  for (const [m, label] of RINGS) {
    const r = radiusOf(m);
    pad.append(svg("circle", { cx: 0, cy: 0, r, class: "ring" }));
    const t = svg("text", { x: r * Math.SQRT1_2 + 0.015, y: r * Math.SQRT1_2 + 0.03, class: "ringLabel" }); t.textContent = label; pad.append(t); // (down the right-behind diagonal)
  }
  pad.append(svg("circle", { cx: 0, cy: 0, r: PAD.zone + PAD.edge / 2, class: "zone" }));
  // the listener, facing up (ahead)
  pad.append(svg("path", { d: "M -0.035 -0.045 L 0 -0.1 L 0.035 -0.045 Z", class: "head" }), svg("circle", { cx: 0, cy: 0, r: 0.055, class: "head" }));
  const ahead = svg("text", { x: 0, y: -1.035, class: "ahead" }); ahead.textContent = "ahead"; pad.append(ahead);
  const dot = svg("circle", { cx: 0, cy: 0, r: 0.065, class: "dot" }); pad.append(dot);
  const read = document.createElement("div"); read.className = "val";
  let at = { ...start };
  const paint = () => { dot.setAttribute("cx", String(at.x)); dot.setAttribute("cy", String(-at.y)); read.textContent = placeText(at.x, at.y); };
  const move = (x: number, y: number) => {
    const r = Math.hypot(x, y), k = r > 1 ? 1 / r : 1;
    at = { x: x * k, y: y * k }; paint(); onMove(at);
  };
  const point = (e: PointerEvent) => {
    const b = pad.getBoundingClientRect(), s = 2.24 / b.width;
    move((e.clientX - b.left) * s - 1.12, -((e.clientY - b.top) * s - 1.12));
  };
  pad.addEventListener("pointerdown", e => { pad.setPointerCapture(e.pointerId); point(e); });
  pad.addEventListener("pointermove", e => { if (pad.hasPointerCapture(e.pointerId)) point(e); });
  pad.addEventListener("dblclick", () => move(0, 0));
  pad.addEventListener("keydown", e => {
    const d = 0.03, k: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] };
    if (!k[e.key]) return;
    e.preventDefault(); move(at.x + k[e.key][0], at.y + k[e.key][1]);
  });
  paint();
  wrap.append(pad, read);
  return wrap;
}
