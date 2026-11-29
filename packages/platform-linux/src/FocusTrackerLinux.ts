import { FocusTracker } from "@kladd/core";
import { type FocusSnapshot, FocusTrackingFailed, emptyFocus } from "@kladd/domain";
import { Effect, Layer, Option, Stream } from "effect";
import { loadDesktopEntries, nameFor } from "./desktopEntries";
import {
  type Client,
  decodeActiveWindow,
  decodeClients,
  decodeMonitors,
  events,
  focusOf,
  originOf,
  parseEvent,
  request,
} from "./hyprland";
import { reasonOf } from "./tools";

const failed = (cause: unknown) => new FocusTrackingFailed({ reason: reasonOf(cause) });

/** socket2 events after which the watched app's snapshot may have changed. */
const focusEvents = new Set(["activewindowv2", "windowtitlev2", "closewindow"]);

/** One change fires a burst of events (a new window: open, focus, title); read once after it. */
const watchDebounce = "150 millis";

/**
 * Linux FocusTracker, Hyprland only: the focused window from Hyprland's IPC, its app's readable
 * name from the `.desktop` entry matching its window class. Hyprland has no element, caret or
 * selected rows, and needs no permission. `excludePid` is Kladd's main process, which owns its
 * XWayland windows. See docs/internals/linux.md.
 */
export const FocusTrackerLinux = (excludePid: number) =>
  Layer.effect(
    FocusTracker,
    Effect.gen(function* () {
      const entries = yield* loadDesktopEntries(process.env);
      const name = (windowClass: string) => nameFor(entries, windowClass);

      /** The focused window that is not Kladd's, and where overlay coordinates start. */
      const read = Effect.gen(function* () {
        const [active, monitors] = yield* Effect.all([
          request("j/activewindow").pipe(Effect.flatMap(decodeActiveWindow)),
          request("j/monitors").pipe(Effect.flatMap(decodeMonitors)),
        ]);
        const window: Client | null =
          "address" in active && active.pid !== excludePid ? active : null;
        return { window, snapshot: focusOf(window, originOf(monitors), name) };
      }).pipe(Effect.mapError(failed));

      const current = read.pipe(
        Effect.map(({ snapshot }) => snapshot),
        Effect.withSpan("FocusTrackerLinux.current"),
      );

      // Follows the app in front when it starts, like macOS: a new snapshot when it focuses another
      // of its windows or a title changes, and the end once it has no windows left.
      const watch = Stream.unwrap(
        Effect.gen(function* () {
          const first = yield* read;
          if (first.window === null) return Stream.make(emptyFocus);
          const pid = first.window.pid;
          const appAlive = request("j/clients").pipe(
            Effect.flatMap(decodeClients),
            Effect.map((clients) => clients.some((client) => client.pid === pid)),
            Effect.mapError(failed),
          );
          const later = events.pipe(
            Stream.mapError(failed),
            Stream.filter((line) => focusEvents.has(parseEvent(line)?.name ?? "")),
            Stream.debounce(watchDebounce),
            Stream.mapEffect(() =>
              Effect.all([appAlive, read]).pipe(
                Effect.map(([alive, now]) =>
                  !alive
                    ? Option.none<Option.Option<FocusSnapshot>>()
                    : Option.some(
                        now.window?.pid === pid ? Option.some(now.snapshot) : Option.none(),
                      ),
                ),
              ),
            ),
            Stream.takeWhile(Option.isSome),
            Stream.map((next) => next.value),
            Stream.filter(Option.isSome),
            Stream.map((next) => next.value),
          );
          return Stream.concat(Stream.make(first.snapshot), later).pipe(
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          );
        }),
      ).pipe(Stream.withSpan("FocusTrackerLinux.watch"));

      const granted = Effect.succeed("granted" as const);
      return FocusTracker.of({ current, watch, permission: granted, requestPermission: granted });
    }),
  );
