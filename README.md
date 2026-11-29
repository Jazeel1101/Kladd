<p align="center">
  <img src="logo/variants/kladd-symbol-app-icon.svg" width="96" alt="Kladd app icon">
</p>

<h1 align="center">Kladd</h1>

<p align="center">Records what you do on screen and helps you write your log about it. Everything stays on your Mac.</p>

<p align="center">
  <img src=".github/readme/summary-overlay.png" width="760" alt="Kladd's pill on the left screen edge, with the summary of a work session open beside a log being written in TextEdit">
</p>

## How to use Kladd

Kladd lives in your menu bar. During a session, a small capsule under the menu bar shows that it is recording.

1. **Start a session** from Kladd's menu bar item.
2. **Work as usual.** The capsule shows a red dot and the time. Point at it, or use the menu, to take a screenshot (`⌃⇧C`), record a clip and talk about what you are doing (`⌥⇧C`), or end the session. During a clip, hold `⇧` and move the pointer to draw on the screen.
3. **End the session.** Kladd writes a summary of what you did, using your own LLM key or subscription, and shows it under the capsule. Write your log from it, then press Done.

## Development

```sh
pnpm install
pnpm dev            # UI dev server + Electron with rebuild on change
vp run check        # the full gate: format, lint, types, graph, tests
pnpm --filter @kladd/desktop package   # build a macOS app into apps/desktop/release
```

Architecture and conventions: [AGENTS.md](AGENTS.md).
