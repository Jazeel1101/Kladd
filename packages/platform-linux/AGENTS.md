# @kladd/platform-linux

Linux implementations of core's platform ports, for Hyprland on Wayland, plus what apps/desktop's windows need from Hyprland (`src/overlayHost.ts`). Each port runs command line tools (`grim`, `gpu-screen-recorder`, `ffmpeg`, `whisper-cli`) through `src/tools.ts` and talks to Hyprland's sockets through `src/hyprland.ts`.
Imports: `@kladd/core`, `@kladd/domain`, any npm package, `node:*`.
Copy: `src/FocusTrackerLinux.ts`. A missing tool or compositor fails with the port's tagged error, never a crash.
Coordinates, overlays and what is stubbed: `docs/internals/linux.md`.
