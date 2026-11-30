# The design canvas

The Doop canvas (https://doop.design/c/H51NbZGsOa) shows every state of the app, drawn by the app's own components. Its frames used to be hand-made beside the app, and the two drifted apart.

- **Where a state comes from:** `apps/ui/src/canvas/frames.tsx` lists the cover and every state, rendered with sample data from `fixtures.ts`.
  - The native menu comes from `menuEntries`, and the error dialogs' text from `ErrorDialog.ts` (both in `packages/domain`): the same code the app uses.
  - The tray icons and the logo are the app's own files.
  - Animations, such as the screenshot flight and the ink fade, play on a loop.
- **To change a design:** change the component, or add a frame to `frames.tsx`. Then run `pnpm --filter @kladd/ui canvas`.
  - The script needs `doop login` once.
  - It replaces each frame by name. A state that changes gets a new frame, so comments stay with the state they were about.
  - It deletes coded frames the code no longer lists from the pages it draws.
- **Canvas components:** only Specimen and PageHeader, the frame chrome, live on the canvas itself. Never redraw an app state there.
- **Font:** Geist is in the canvas's font library. Upload it again with `doop call upload_font` if the canvas is ever recreated.
- **Tests:** `vp test` renders every frame (`frames.test.tsx`), so a state that breaks fails the check.
