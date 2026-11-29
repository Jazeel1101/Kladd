import { connect } from "node:net";
import { join } from "node:path";
import { type FocusSnapshot, type Point, type Rect, emptyFocus } from "@kladd/domain";
import { Cause, Effect, Queue, Schema, Stream } from "effect";
import { reasonOf } from "./tools";

/**
 * Hyprland's IPC: the request socket (what `hyprctl` talks to) and the event socket (socket2).
 * Kladd's windows run under XWayland (docs/internals/linux.md), whose coordinates start at the
 * top-left of the bounding box of all monitors, so Hyprland's layout coordinates are shifted by
 * `origin` into the ones Electron, the overlays and FocusSnapshot use.
 */

/** The folder of this session's Hyprland sockets, or null outside Hyprland. */
const socketDir = (env: NodeJS.ProcessEnv): string | null => {
  const signature = env["HYPRLAND_INSTANCE_SIGNATURE"];
  const runtime = env["XDG_RUNTIME_DIR"];
  return signature && runtime ? join(runtime, "hypr", signature) : null;
};

const socketPath = (name: string): Effect.Effect<string, string> => {
  const dir = socketDir(process.env);
  return dir === null ? Effect.fail("not running under Hyprland") : Effect.succeed(join(dir, name));
};

/** Sends one request, such as "j/activewindow", and returns the whole answer. */
export const request = (command: string): Effect.Effect<string, string> =>
  socketPath(".socket.sock").pipe(
    Effect.flatMap((path) =>
      Effect.callback<string, string>((resume) => {
        const socket = connect(path);
        const chunks: Array<Buffer> = [];
        socket.on("connect", () => socket.end(command));
        socket.on("data", (chunk) => chunks.push(chunk));
        socket.on("error", (error) => resume(Effect.fail(reasonOf(error))));
        socket.on("close", (failed) => {
          if (!failed) resume(Effect.succeed(Buffer.concat(chunks).toString("utf8")));
        });
        return Effect.sync(() => socket.destroy());
      }),
    ),
    Effect.timeoutOrElse({
      duration: "2 seconds",
      orElse: () => Effect.fail(`Hyprland did not answer ${command}`),
    }),
  );

/** socket2's lines, such as "activewindow>>notion,Page". Ends if Hyprland closes it. */
export const events: Stream.Stream<string, string> = Stream.unwrap(
  Effect.map(socketPath(".socket2.sock"), (path) =>
    Stream.callback<string, string>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const socket = connect(path);
          let rest = "";
          socket.on("data", (chunk) => {
            const lines = (rest + chunk.toString("utf8")).split("\n");
            rest = lines.pop() ?? "";
            for (const line of lines) if (line !== "") Queue.offerUnsafe(queue, line);
          });
          socket.on("error", (error) => Queue.failCauseUnsafe(queue, Cause.fail(reasonOf(error))));
          socket.on("close", () => Queue.endUnsafe(queue));
          return socket;
        }),
        (socket) => Effect.sync(() => socket.destroy()),
      ),
    ),
  ),
);

/** One socket2 line, split at the first ">>". */
export const parseEvent = (
  line: string,
): { readonly name: string; readonly data: string } | null => {
  const at = line.indexOf(">>");
  return at <= 0 ? null : { name: line.slice(0, at), data: line.slice(at + 2) };
};

const Pair = Schema.Tuple([Schema.Finite, Schema.Finite]);

const Monitor = Schema.Struct({
  id: Schema.Finite,
  name: Schema.String,
  x: Schema.Finite,
  y: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
  scale: Schema.Finite,
  transform: Schema.Finite,
  /** Space bars such as waybar keep: left, top, right, bottom. */
  reserved: Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite]),
  focused: Schema.Boolean,
  disabled: Schema.optional(Schema.Boolean),
});
export type Monitor = typeof Monitor.Type;

/** A monitor in overlay coordinates, and where its bars leave room for windows. */
export interface Display {
  readonly name: string;
  readonly bounds: Rect;
  readonly workArea: Rect;
}

/** `j/monitors`. */
export const decodeMonitors = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(Monitor)),
);

/** Where overlay coordinates start, in Hyprland's: the top-left of all monitors. */
export const originOf = (monitors: ReadonlyArray<Monitor>): Point => ({
  x: Math.min(0, ...monitors.map((m) => m.x)),
  y: Math.min(0, ...monitors.map((m) => m.y)),
});

/** A monitor's size in layout pixels: rotated by `transform`, divided by `scale`. */
const layoutSize = (m: Monitor) => {
  const turned = m.transform % 2 === 1;
  return {
    width: Math.round((turned ? m.height : m.width) / m.scale),
    height: Math.round((turned ? m.width : m.height) / m.scale),
  };
};

/**
 * The monitors as overlay displays, the main one first: the one at Hyprland's layout origin (0, 0),
 * else the lowest id. Kladd's capsule, screenshots and clips all use the main one.
 */
export const displaysOf = (monitors: ReadonlyArray<Monitor>): ReadonlyArray<Display> => {
  const origin = originOf(monitors);
  const enabled = monitors.filter((m) => m.disabled !== true);
  const main =
    enabled.find((m) => m.x === 0 && m.y === 0) ?? [...enabled].sort((a, b) => a.id - b.id)[0];
  return [...enabled]
    .sort((a, b) => (a === main ? -1 : b === main ? 1 : a.id - b.id))
    .map((m) => {
      const { width, height } = layoutSize(m);
      const bounds = { x: m.x - origin.x, y: m.y - origin.y, width, height };
      const [left, top, right, bottom] = m.reserved;
      return {
        name: m.name,
        bounds,
        workArea: {
          x: bounds.x + left,
          y: bounds.y + top,
          width: width - left - right,
          height: height - top - bottom,
        },
      };
    });
};

/** `j/cursorpos`, in Hyprland's coordinates. */
export const decodeCursor = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
);

const Client = Schema.Struct({
  address: Schema.String,
  class: Schema.String,
  title: Schema.String,
  pid: Schema.Finite,
  at: Pair,
  size: Pair,
  pinned: Schema.Boolean,
  floating: Schema.Boolean,
});
export type Client = typeof Client.Type;

/** `j/clients`. */
export const decodeClients = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(Client)),
);

/** `j/activewindow`: a client, or `{}` when no window has focus. */
export const decodeActiveWindow = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Union([Client, Schema.Struct({})])),
);

/**
 * The focused window as a FocusSnapshot, in overlay coordinates. Hyprland knows the window and its
 * title, but not the focused element, the caret or selected rows. `name` gives the app's readable
 * name from its window class (its `.desktop` entry, see desktopEntries.ts).
 */
export const focusOf = (
  window: Client | null,
  origin: Point,
  name: (windowClass: string) => string,
): FocusSnapshot =>
  window === null || window.class === ""
    ? emptyFocus
    : {
        app: { bundleId: window.class, name: name(window.class) },
        window: {
          x: window.at[0] - origin.x,
          y: window.at[1] - origin.y,
          width: window.size[0],
          height: window.size[1],
        },
        title: window.title === "" ? null : window.title,
        element: null,
        caret: null,
        selection: [],
      };

/** A window as Hyprland's dispatchers name it. */
export const windowSelector = (address: string) => `address:${address}`;

/** Changes Hyprland's config at runtime, as `eval <lua>` first, then the classic `keyword`. */
export const dispatchConfig = (lua: string, classic: string) =>
  request(lua).pipe(
    Effect.filterOrFail(
      (answer) => answer.trim() === "ok",
      (answer) => answer.trim(),
    ),
    Effect.catch(() => request(classic)),
    Effect.flatMap((answer) => (answer.trim() === "ok" ? Effect.void : Effect.fail(answer.trim()))),
  );

/**
 * Runs a dispatcher in both of Hyprland's config languages: Lua (0.53 and later with a Lua
 * config) first, then the classic `dispatch <name> <args>`.
 */
export const dispatch = (lua: string, classic: string) =>
  dispatchConfig(`dispatch ${lua}`, `dispatch ${classic}`);

/** Whether Kladd runs inside a Hyprland session. */
export const onHyprland = (): boolean => socketDir(process.env) !== null;
