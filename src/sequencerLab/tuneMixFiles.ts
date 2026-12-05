// The tunes' saved mixes bundled with a build, by tune folder (sequencerLab/tuneMixes.ts reads them; not loaded by the dev server).
const FOUND = import.meta.glob("../../music/tunes/*/mix.json", { query: "?url", import: "default", eager: true }) as Record<string, string>;
export const MIX_FILES: Record<string, string> = Object.fromEntries(Object.entries(FOUND).map(([path, url]) => [path.split("/").at(-2)!, url]));
