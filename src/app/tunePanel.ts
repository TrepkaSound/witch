// The composer's tunes in the game: a small panel over it (docs/notes/sequencer.md, In the game; shown with ?tune), to see how
// the game is driving the music and to override it while playing: the intensity the game asks for (or a slider's), the section
// (the game's pick, or one chosen), where the music's heard from, and what each part is playing.
export interface TuneOverrides { intensity: number | null; section: string | null }

export class TunePanel {
  readonly overrides: TuneOverrides = { intensity: null, section: null };
  private box: HTMLDivElement;
  private info: HTMLPreElement;
  private slider: HTMLInputElement;
  private auto: HTMLInputElement;
  private section: HTMLSelectElement;

  constructor(title: string, sections: string[]) {
    const box = this.box = document.createElement("div");
    box.style.cssText = "position:fixed;top:8px;right:8px;z-index:9999;background:rgba(20,16,30,.85);color:#e8e0f5;font:12px/1.4 system-ui,sans-serif;padding:8px 10px;border-radius:8px;border:1px solid #4a3d60;min-width:220px;pointer-events:auto";
    const head = document.createElement("div"); head.style.cssText = "display:flex;justify-content:space-between;gap:8px;font-weight:600;margin-bottom:4px";
    const name = document.createElement("span"); name.textContent = `♪ ${title}`;
    const fold = document.createElement("button"); fold.textContent = "–"; fold.title = "Fold the panel";
    fold.style.cssText = "background:none;border:1px solid #4a3d60;color:inherit;border-radius:4px;cursor:pointer;padding:0 6px";
    const body = document.createElement("div");
    fold.addEventListener("click", () => { body.hidden = !body.hidden; fold.textContent = body.hidden ? "+" : "–"; });
    head.append(name, fold);
    // intensity: the game's, or the slider's
    const row = document.createElement("label"); row.style.cssText = "display:flex;align-items:center;gap:6px";
    this.auto = document.createElement("input"); this.auto.type = "checkbox"; this.auto.checked = true;
    this.slider = document.createElement("input"); this.slider.type = "range"; this.slider.min = "0"; this.slider.max = "100"; this.slider.style.flex = "1";
    this.slider.disabled = true;
    this.auto.addEventListener("change", () => { this.slider.disabled = this.auto.checked; this.overrides.intensity = this.auto.checked ? null : Number(this.slider.value) / 100; });
    this.slider.addEventListener("input", () => { this.overrides.intensity = Number(this.slider.value) / 100; });
    row.append("Intensity", this.slider, this.auto, "game");
    const srow = document.createElement("label"); srow.style.cssText = "display:flex;align-items:center;gap:6px;margin-top:4px";
    this.section = document.createElement("select");
    this.section.append(new Option("the game's", ""), ...sections.map(k => new Option(k ? `Section ${k}` : "One section", k)));
    this.section.addEventListener("change", () => { this.overrides.section = this.section.value === "" ? null : this.section.value; });
    srow.append("Section", this.section);
    this.info = document.createElement("pre"); this.info.style.cssText = "margin:6px 0 0;font:11px/1.35 ui-monospace,monospace;white-space:pre";
    body.append(row, srow, this.info);
    box.append(head, body);
    // (keys pressed in the panel stay in it, not steering the witch)
    for (const ev of ["keydown", "keyup"]) box.addEventListener(ev, e => e.stopPropagation());
    document.body.append(box);
  }

  /** The frame's numbers shown; the game's intensity on the slider while it's following the game. */
  show(gameIntensity: number, lines: string[]): void {
    if (this.overrides.intensity === null) this.slider.value = String(Math.round(gameIntensity * 100));
    const text = lines.join("\n");
    if (this.info.textContent !== text) this.info.textContent = text;
  }

  dispose(): void { this.box.remove(); }
}
