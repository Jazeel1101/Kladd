import { InkCanvas } from "@kladd/core";
import {
  type InkFrame,
  type InkPoint,
  type Mark,
  type Rect,
  emptyInk,
  inkFade,
  inkHold,
  isInk,
  markOf,
  noInk,
  pollInk,
} from "@kladd/domain";
import { Clock, Effect, Option, Schedule, type Scope, Stream } from "effect";
import { dispatchConfig, events, parseEvent } from "./hyprland";
import { hyprlandCursor, hyprlandLayout } from "./hyprlandHost";

/**
 * Ink during a clip under Hyprland, by the rules of macOS's (domain Ink.ts): Hyprland binds tell
 * which modifiers are held, the pointer is polled from Hyprland while ⇧ is, and the strokes go to
 * InkCanvas and the clip's `marks.jsonl`. See docs/internals/linux.md.
 */

const modifiers = [
  "Shift_L",
  "Shift_R",
  "Control_L",
  "Control_R",
  "Alt_L",
  "Alt_R",
  "Super_L",
  "Super_R",
] as const;
type Modifier = (typeof modifiers)[number];

/** A modifier key going down or up, in any app. */
export interface ModifierKey {
  readonly key: Modifier;
  readonly down: boolean;
}

/** The custom event a modifier bind sends, after `custom>>` on socket2. */
const modifierEvent = ({ key, down }: ModifierKey) => `kladd:ink:${key}:${down ? "down" : "up"}`;

/** A socket2 line as the modifier key it reports, or null for any other line. */
export const parseModifierKey = (line: string): ModifierKey | null => {
  const event = parseEvent(line);
  if (event?.name !== "custom") return null;
  for (const key of modifiers) {
    for (const down of [true, false]) {
      if (event.data === modifierEvent({ key, down })) return { key, down };
    }
  }
  return null;
};

/**
 * Removes the modifier binds, such as those a Kladd killed mid-clip left behind: runtime binds
 * last until Hyprland reloads its config.
 */
export const unbindModifierKeys = Effect.forEach(
  modifiers,
  (key) => Effect.ignore(dispatchConfig(`eval hl.unbind("${key}")`, `keyword unbind ,${key}`)),
  { discard: true },
);

/**
 * Each press and release of ⇧, ⌃, ⌥ and ⊞ for as long as the stream runs, from Hyprland binds that
 * pass the key on to the app (non-consuming), whatever else is held (ignoring mods), and that a
 * shortcut such as ⌃⇧C can't switch off while ⇧ is down (transparent: not shadowed). They are
 * added again after a config reload drops them, and removed when the stream ends.
 */
export const hyprlandModifierKeys: Stream.Stream<ModifierKey, string> = (() => {
  const bindOne = (key: Modifier, down: boolean) => {
    const event = modifierEvent({ key, down });
    const release = down ? "" : " release = true,";
    return dispatchConfig(
      `eval hl.bind("${key}", hl.dsp.event("${event}"), {${release} non_consuming = true, ignore_mods = true, transparent = true })`,
      `keyword bind${down ? "" : "r"}nit ,${key},event,${event}`,
    );
  };
  const bind = unbindModifierKeys.pipe(
    Effect.andThen(
      Effect.forEach(modifiers, (key) => Effect.andThen(bindOne(key, true), bindOne(key, false)), {
        discard: true,
      }),
    ),
  );
  return Stream.unwrap(
    Effect.acquireRelease(bind, () => unbindModifierKeys).pipe(
      Effect.as(
        events.pipe(
          Stream.filterEffect((line) =>
            line.startsWith("configreloaded>>")
              ? Effect.as(Effect.ignore(bind), false)
              : Effect.succeed(true),
          ),
          Stream.map(parseModifierKey),
          Stream.filter((key): key is ModifierKey => key !== null),
        ),
      ),
    ),
  );
})();

/** How often the pointer is read while ⇧ is held, and the fading strokes are let go of. */
const inkPoll = "16 millis";
const shown = (inkHold + inkFade) * 1000;

/**
 * Draws ink for one clip until the scope closes: `keys` says which modifiers are held, `pointer`
 * where the pointer is on the main display (null off it), and each finished stroke goes to
 * `write`, `t` counting from `startedAt` (epoch ms). Returns `annotate`, which draws as if ⇧ were
 * held while on, and `stop`, which writes the stroke being drawn and clears the canvas; closing the
 * scope without it drops that stroke.
 */
export const drawInk = Effect.fn("InkLinux.drawInk")(function* (
  keys: Stream.Stream<ModifierKey, string>,
  pointer: Effect.Effect<InkPoint | null>,
  write: (mark: Mark) => Effect.Effect<void>,
  startedAt: number,
): Effect.fn.Return<
  {
    readonly annotate: (on: boolean) => Effect.Effect<void>;
    readonly stop: Effect.Effect<void>;
  },
  never,
  InkCanvas | Scope.Scope
> {
  const canvas = yield* InkCanvas;
  const held = new Set<Modifier>();
  let input = noInk;
  let fading: ReadonlyArray<{
    readonly id: number;
    readonly points: ReadonlyArray<InkPoint>;
    readonly since: number;
  }> = [];
  let strokes = 0;
  let drawn: InkFrame = emptyInk;

  yield* keys.pipe(
    Stream.runForEach(({ key, down }) =>
      Effect.sync(() => (down ? held.add(key) : held.delete(key))),
    ),
    Effect.catch((reason) =>
      Effect.logWarning("Ink is off: Hyprland's keys are unreadable", reason),
    ),
    Effect.forkScoped,
  );

  const show = (frame: InkFrame) =>
    frame.live === drawn.live &&
    frame.fading.length === drawn.fading.length &&
    frame.fading.every((stroke, i) => stroke.id === drawn.fading[i]?.id)
      ? Effect.void
      : Effect.suspend(() => {
          drawn = frame;
          return canvas.draw(frame);
        });

  const finished = (stroke: NonNullable<ReturnType<typeof pollInk>[1]>, now: number) =>
    Effect.suspend(() => {
      fading = [...fading, { id: strokes++, points: stroke.points, since: now }];
      return write(markOf(stroke));
    });

  const tick = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const shift = held.has("Shift_L") || held.has("Shift_R");
    if (!shift && !input.annotating && input.live === null && fading.length === 0) return;
    const otherModifiers = [...held].some((key) => !key.startsWith("Shift"));
    const point = (shift || input.annotating) && !otherModifiers ? yield* pointer : null;
    const [next, stroke] = pollInk(input, {
      shift,
      otherModifiers,
      point,
      at: (now - startedAt) / 1000,
    });
    input = next;
    if (stroke !== null) yield* finished(stroke, now);
    fading = fading.filter((f) => now - f.since < shown);
    yield* show({
      live: input.live !== null && isInk(input.live) ? input.live.points : null,
      fading: fading.map(({ id, points }) => ({ id, points })),
    });
  });
  yield* tick.pipe(Effect.repeat(Schedule.spaced(inkPoll)), Effect.forkScoped);

  const stop = Effect.gen(function* () {
    const last = input.live !== null && isInk(input.live) ? input.live : null;
    input = noInk;
    if (last !== null) yield* write(markOf(last));
    fading = [];
    yield* show(emptyInk);
  });
  yield* Effect.addFinalizer(() => Effect.ignore(canvas.draw(emptyInk)));
  const annotate = (on: boolean) =>
    Effect.sync(() => {
      input = { ...input, annotating: on };
    });
  return { annotate, stop };
});

/**
 * Where Hyprland's pointer is on `main` (overlay coordinates), from its top-left corner; null off
 * it or when Hyprland doesn't answer.
 */
export const pointerOn = (main: Rect, origin: { readonly x: number; readonly y: number }) =>
  hyprlandCursor(origin).pipe(
    Effect.option,
    Effect.map(
      Option.match({
        onNone: () => null,
        onSome: ({ x, y }): InkPoint | null =>
          x >= main.x && x < main.x + main.width && y >= main.y && y < main.y + main.height
            ? [x - main.x, y - main.y]
            : null,
      }),
    ),
  );

/** The main display and where overlay coordinates start, for pointerOn. */
export const inkLayout = hyprlandLayout.pipe(
  Effect.map((layout) => ({ main: layout.displays[0]?.bounds ?? null, origin: layout.origin })),
);
