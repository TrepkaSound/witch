// AudioWorklet code (a string) loaded onto an audio context once, however many nodes use it (the sequencer runs several synths).
const loaded = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>();

export function loadWorklet(ctx: BaseAudioContext, code: string): Promise<void> {
  let mine = loaded.get(ctx);
  if (!mine) { mine = new Map(); loaded.set(ctx, mine); }
  let p = mine.get(code);
  if (!p) {
    const url = URL.createObjectURL(new Blob([code], { type: "application/javascript" }));
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    mine.set(code, p);
  }
  return p;
}
