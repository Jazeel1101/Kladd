// `pnpm canvas`: pushes every state in src/canvas/frames.tsx to the design canvas (Doop), drawn by
// the app's own components (docs/operations/design-canvas.md). On the pages it owns, a frame code
// no longer has is deleted, so those pages show the app and nothing else.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build, createServer } from "vite";

const root = join(import.meta.dirname, "..");
const out = join(root, "dist-canvas");
const agent = "Kladd canvas";

const doop = (...args: Array<string>): unknown => {
  const text = execFileSync("doop", [...args, "--json", "--agent", agent], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  const result = JSON.parse(text);
  if (result.ok !== true) throw new Error(`doop ${args[0]}: ${text}`);
  return result.data;
};

// 1. Which states there are, from code.
const server = await createServer({
  root,
  configFile: false,
  logLevel: "warn",
  server: { middlewareMode: true },
  plugins: [react()],
});
const { frames } = (await server.ssrLoadModule("/src/canvas/frames.tsx")) as {
  frames: ReadonlyArray<{
    page: string;
    code: string;
    name: string;
    size: readonly [number, number];
    bare?: boolean;
  }>;
};
await server.close();

// 2. The canvas script and its CSS, one file each.
await build({
  root,
  configFile: false,
  logLevel: "warn",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: out,
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: join(root, "canvas.html"),
      output: { entryFileNames: "canvas.js", assetFileNames: "[name][extname]" },
    },
  },
});
// Pictures (the tray icons, the logo) go up as canvas assets: Doop refuses data: URIs. Geist is
// in the canvas's font library (uploaded once with `doop call upload_font`), and Doop writes its
// @font-face into each frame that names "Geist".
const upload = (file: string): string => {
  const { assets } = doop("asset", "upload", join(out, file)) as { assets: Array<{ url: string }> };
  const url = assets[0]?.url;
  if (url === undefined) throw new Error(`doop asset upload ${file}: no URL`);
  return url;
};
const cssFile = readdirSync(out).find((file) => file.endsWith(".css")) ?? "canvas.css";
let js = readFileSync(join(out, "canvas.js"), "utf8").replace(/<\/script/gi, "<\\/script");
const css = readFileSync(join(out, cssFile), "utf8")
  .replace(/@font-face\s*\{[^}]*\}/g, "")
  .replace(/"?Geist Variable"?/g, '"Geist"');
for (const file of readdirSync(out)) {
  if (file.endsWith(".png") || file.endsWith(".svg")) js = js.replaceAll(`/${file}`, upload(file));
}

const header = 56;
const html = (frame: (typeof frames)[number]) =>
  `<!doctype html><html lang="nb" class="dark"><head><meta charset="utf-8">` +
  `<style>${css}</style><style>html,body{margin:0;height:100%;background:transparent}</style></head><body>` +
  (frame.bare === true
    ? `<div data-frame="${frame.code}"></div>`
    : `<doop-use component="Specimen" code="${frame.code}" name="${frame.name}" stage="desktop"><template slot="stage"><div data-frame="${frame.code}"></div></template></doop-use>`) +
  `<script type="module">${js}</script></body></html>`;

// 3. Sync: replace what is there, create what is new, delete what code dropped.
type Canvas = {
  canvas: { pages: ReadonlyArray<{ id: string; name: string }> };
  frames: ReadonlyArray<{ id: string; name: string; pageId: string }>;
};
const before = doop("frames") as Canvas;
const pages = new Map(before.canvas.pages.map((page) => [page.name, page.id]));
const pageOf = (name: string): string => {
  const known = pages.get(name);
  if (known !== undefined) return known;
  const made = doop("call", "create_canvas_page", `name=${name}`) as { id: string };
  pages.set(name, made.id);
  return made.id;
};

const codeOf = (name: string) => /^([A-Z]-\d\d) /.exec(name)?.[1];
const owned = new Set(frames.map((frame) => pageOf(frame.page)));
const tmp = join(out, "frame.html");
const write = (text: string) => writeFileSync(tmp, text);
const gap = 80;
const top = 380;

/** Replaces the frame with this code on its page, or creates it; then puts it where it goes. */
const put = (
  code: string | null,
  name: string,
  page: string,
  text: string,
  box: { x: number; y: number; width: number; height: number },
) => {
  const pageId = pageOf(page);
  const existing = before.frames.find(
    (f) =>
      f.pageId === pageId &&
      (code === null
        ? codeOf(f.name) === undefined && /About this page|—/.test(f.name)
        : f.name === name),
  );
  write(text);
  const placed = [`x:=${box.x}`, `y:=${box.y}`, `width:=${box.width}`, `height:=${box.height}`];
  if (existing === undefined) {
    doop("call", "create_frame", `pageId=${pageId}`, `name=${name}`, `html@=${tmp}`, ...placed);
  } else {
    doop("call", "set_frame_html", `frame_id=${existing.id}`, `html@=${tmp}`);
    doop("call", "update_frame", `frame_id=${existing.id}`, `name=${name}`, ...placed);
  }
  console.log(`${existing === undefined ? "created" : "updated"}  ${name}`);
  return existing?.id;
};

const kept = new Set<string>();
for (const page of new Set(frames.map((frame) => frame.page))) {
  const on = frames.filter((f) => f.page === page);
  const bare = on.every((f) => f.bare === true);
  const about = bare
    ? undefined
    : put(
        null,
        `${page} — About this page`,
        page,
        `<!doctype html><html><body style="margin:0"><doop-use component="PageHeader" eyebrow="${page.slice(0, 2)}" title="${page.slice(3)}" description="Drawn by the app's own components from apps/ui/src/canvas/frames.tsx, with sample data. Change a state there and run pnpm canvas; edits made here are overwritten. ${on.map((f) => f.code).join(", ")}."></doop-use></body></html>`,
        { x: 0, y: 0, width: 720, height: 300 },
      );
  if (about !== undefined) kept.add(about);
  let x = 0;
  for (const frame of on) {
    const [width, stage] = frame.size;
    const id = put(
      frame.code,
      frame.bare === true ? frame.name : `${frame.code} ${frame.name}`,
      page,
      html(frame),
      {
        x,
        y: bare ? 0 : top,
        width,
        height: frame.bare === true ? stage : stage + header,
      },
    );
    if (id !== undefined) kept.add(id);
    x += width + gap;
  }
}

for (const frame of before.frames) {
  if (!owned.has(frame.pageId) || kept.has(frame.id)) continue;
  // A frame whose state changed is a new frame, so its comments stay with the old state.
  if (codeOf(frame.name) === undefined) continue;
  doop("call", "delete_frame", `frame_id=${frame.id}`);
  console.log(`deleted  ${frame.name}`);
}
