// The sequencer's "Save mix" (docs/notes/sequencer.md, Tunes; the composer, 2026-12-05: "Add a button to save the mixer settings
// per tune after changes have been made"): on the local dev server only, the page posts a tune's mix and it's written beside the
// tune's MIDI files, music/tunes/<tune>/mix.json, to be committed with them. A build reads the files as they are (no saving there).
// The page reads them through GET here, and the dev server is told not to reload the page when one is written.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

export const TUNE_MIX_URL = "/__tune-mix";

export function tuneMix(): Plugin {
  let root = ".";
  /** the tune's folder, if it is one (named exactly as one in music/tunes: nothing else can be written) */
  const folderOf = (name: string | null) => {
    const tunes = resolve(root, "music/tunes");
    return name && readdirSync(tunes).includes(name) && statSync(resolve(tunes, name)).isDirectory() ? resolve(tunes, name) : null;
  };
  return {
    name: "tune-mix",
    apply: "serve",
    configResolved(config) { root = config.root; },
    // (a mix written isn't a change to the page: no reload while it plays)
    hotUpdate({ file }) { if (/\/music\/tunes\/[^/]+\/mix\.json$/.test(file)) return []; },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url ?? "", "http://x");
        if (url.pathname !== TUNE_MIX_URL) { next(); return; }
        const dir = folderOf(url.searchParams.get("tune"));
        const reply = (status: number, body: string) => { response.statusCode = status; response.setHeader("Content-Type", "application/json; charset=utf-8"); response.setHeader("Cache-Control", "no-store"); response.end(body); };
        if (!dir) { reply(404, JSON.stringify({ error: "no such tune" })); return; }
        const file = resolve(dir, "mix.json");
        if (request.method === "GET") { reply(200, existsSync(file) ? readFileSync(file, "utf8") : "null"); return; }
        if (request.method !== "POST") { reply(405, JSON.stringify({ error: "GET or POST" })); return; }
        let body = "";
        request.on("data", (chunk: Buffer) => { body += chunk.toString("utf8"); if (body.length > 1_000_000) request.destroy(); });
        request.on("end", () => {
          try {
            const mix = JSON.parse(body) as unknown;
            if (!mix || typeof mix !== "object" || !("parts" in mix)) throw new Error("not a mix");
            writeFileSync(file, `${JSON.stringify(mix, null, 2)}\n`);
            reply(200, JSON.stringify({ ok: true }));
          } catch (e) { reply(400, JSON.stringify({ error: (e as Error).message })); }
        });
      });
    },
  };
}
