<p align="center">
  <img src="logo/variants/kladd-symbol-app-icon.svg" width="96" alt="Kladd app icon">
</p>

<h1 align="center">Kladd</h1>

<p align="center">Records what you do on screen and helps you write your log about it. Everything stays on your Mac.</p>

<p align="center">
  <img src=".github/readme/summary.png" width="760" alt="The summary of a work session, with its screenshots, open beside a log being written in OneNote">
</p>

## How to use Kladd

Kladd lives in your menu bar, which shows the session's time while it records. Nothing else stays on your screen.

1. **Start a session** from Kladd's menu bar item.

   <img src=".github/readme/start-session.png" width="640" alt="Kladd's menu bar menu, with Start session at the top">

2. **Work as usual.** From the menu or the keyboard, take a screenshot (`⌃⇧C`) or record a clip and talk about what you are doing (`⌥⇧C`). While a clip records, a small capsule under the menu bar shows its time and a Finish button; hold `⇧` and move the pointer to draw on the screen.

   <img src=".github/readme/clip.png" width="640" alt="The capsule under the menu bar recording a clip, with a red ring drawn around a heading">

3. **End the session.** Kladd writes a summary of what you did, using your own LLM key or subscription, and shows it beside the app you write in. Write your log from it, then press Done.

## Development

```sh
pnpm install
pnpm dev            # UI dev server + Electron with rebuild on change
vp run check        # the full gate: format, lint, types, graph, tests
pnpm --filter @kladd/desktop package   # build a macOS app into apps/desktop/release
```

Architecture and conventions: [AGENTS.md](AGENTS.md).
