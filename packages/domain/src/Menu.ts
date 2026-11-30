import { appName } from "./AppName";

/** What a menu item does; the desktop app maps each to its action. */
export type MenuAction =
  | "start"
  | "screenshot"
  | "clip"
  | "pause"
  | "resume"
  | "end"
  | "finishLogging"
  | "toggleOverlay"
  | "togglePast"
  | "settings"
  | "quit";

/** One line of the menu: an item, greyed out when it has no action, or a separator. */
export type MenuEntry =
  | {
      readonly label: string;
      readonly action?: MenuAction;
      readonly accelerator?: string;
    }
  | "separator";

/** What the menu is built from. */
export interface MenuState {
  readonly session:
    | { readonly _tag: "None" }
    | { readonly _tag: "Recording"; readonly clip: boolean }
    | { readonly _tag: "Paused"; readonly at: string }
    | { readonly _tag: "Logging" };
  readonly overlayOpen: boolean;
  readonly pastOpen: boolean;
}

/**
 * Kladd's native menu, which the menu bar item opens and the pill on right-click: what the
 * session's state allows, then the overlays, Settings and Quit. The design canvas draws it from
 * this too.
 */
export const menuEntries = ({
  session,
  overlayOpen,
  pastOpen,
}: MenuState): ReadonlyArray<MenuEntry> => {
  const forSession: ReadonlyArray<MenuEntry> = (() => {
    switch (session._tag) {
      case "None":
        return [{ label: "Start session", action: "start" }];
      case "Paused":
        return [
          { label: `Paused at ${session.at}` },
          { label: "Resume session", action: "resume" },
          "separator",
          { label: "End session", action: "end" },
        ];
      case "Recording":
        return [
          { label: "Take screenshot", action: "screenshot", accelerator: "Control+Shift+C" },
          {
            label: session.clip ? "Stop clip" : "Start clip",
            action: "clip",
            accelerator: "Alt+Shift+C",
          },
          "separator",
          { label: "Pause session", action: "pause" },
          { label: "End session", action: "end" },
        ];
      case "Logging":
        return [{ label: "Done logging", action: "finishLogging" }];
    }
  })();
  return [
    ...forSession,
    "separator",
    // Opens it in any state: for trying app adapters in the app the user is in.
    {
      label: overlayOpen ? "Hide logging overlay" : "Show logging overlay",
      action: "toggleOverlay",
    },
    "separator",
    { label: pastOpen ? "Hide past sessions" : "Past sessions…", action: "togglePast" },
    { label: "Settings…", action: "settings" },
    { label: `Quit ${appName}`, action: "quit" },
  ];
};
