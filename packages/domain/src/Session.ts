import { DateTime, Duration, Effect, Schema } from "effect";

/** Identifies one work session. Branded so it cannot be mixed up with other string IDs. */
export const SessionId = Schema.String.pipe(Schema.brand("SessionId"));
export type SessionId = typeof SessionId.Type;

/**
 * What a session captures (GLOSSARY: "opptaksmodus"), chosen before it starts. `manual`: only the
 * screenshots and clips the student takes. `auto`: keyframes of the screen too; not offered yet.
 */
export const CaptureMode = Schema.Literals(["manual", "auto"]);
export type CaptureMode = typeof CaptureMode.Type;

/**
 * A break in an active session (GLOSSARY: "pause"): nothing is captured, and its time counts
 * neither in the session's elapsed time nor toward its auto-end. `endedAt` is null while it lasts.
 */
export const Pause = Schema.Struct({
  startedAt: Schema.DateTimeUtc,
  endedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type Pause = typeof Pause.Type;

/**
 * A work period the student writes one section of their log about (GLOSSARY: "økt"), with
 * everything captured in it. Started and ended from the menu bar or the pill; see sessionState.
 */
export class Session extends Schema.Class<Session, { readonly brand: unique symbol }>("Session")({
  id: SessionId,
  mode: CaptureMode,
  startedAt: Schema.DateTimeUtc,
  /** Null while active. */
  endedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Set by the pill's Done once the student has written its log. */
  loggedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Oldest first; only the last can be open. Missing in session folders from before pauses. */
  pauses: Schema.Array(Pause).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
}) {}

/**
 * `active`: capturing. `ended`: the pill is in logging mode (GLOSSARY: "loggemodus") until its
 * Done makes the session `logged`.
 */
export type SessionState = "active" | "ended" | "logged";

/** Pure logic lives next to the schema it is about. No services, no side effects. */
export const sessionState = (session: Session): SessionState =>
  session.loggedAt !== null ? "logged" : session.endedAt !== null ? "ended" : "active";

/** Whether the session is in a pause: active, its last pause still open. */
export const isPaused = (session: Session): boolean =>
  session.endedAt === null && session.pauses.at(-1)?.endedAt === null;

/** The pauses, the open one ended at `at`. */
const closePause = (pauses: ReadonlyArray<Pause>, at: DateTime.Utc): ReadonlyArray<Pause> =>
  pauses.map((pause) => (pause.endedAt === null ? { ...pause, endedAt: at } : pause));

/** The active session, paused at `at`; as it is if already paused. */
export const pauseSession = (session: Session, at: DateTime.Utc): Session =>
  isPaused(session)
    ? session
    : new Session({
        ...fieldsOf(session),
        pauses: [...session.pauses, { startedAt: at, endedAt: null }],
      });

/** The paused session, resumed at `at`; as it is if not paused. */
export const resumeSession = (session: Session, at: DateTime.Utc): Session =>
  new Session({ ...fieldsOf(session), pauses: closePause(session.pauses, at) });

/** The session, ended at `at`, which ends a pause it is in. */
export const endSession = (session: Session, at: DateTime.Utc): Session =>
  new Session({ ...fieldsOf(session), endedAt: at, pauses: closePause(session.pauses, at) });

/** The ended session, its log written at `at`. */
export const logSession = (session: Session, at: DateTime.Utc): Session =>
  new Session({ ...fieldsOf(session), loggedAt: at });

/** A session's fields as a plain object, which, unlike the instance, can be spread. */
export const fieldsOf = ({ id, mode, startedAt, endedAt, loggedAt, pauses }: Session) => ({
  id,
  mode,
  startedAt,
  endedAt,
  loggedAt,
  pauses,
});

/** How long the session has run, until it ended or `now`, without its pauses: frozen while paused. */
export const elapsed = (
  session: Pick<Session, "startedAt" | "endedAt" | "pauses">,
  now: DateTime.Utc,
): Duration.Duration => {
  const until = session.endedAt ?? now;
  return session.pauses.reduce(
    (left, { startedAt, endedAt }) => {
      const to = DateTime.min(endedAt ?? until, until);
      return DateTime.isLessThan(startedAt, to)
        ? Duration.subtract(left, DateTime.distance(startedAt, to))
        : left;
    },
    DateTime.distance(session.startedAt, until),
  );
};

/**
 * A running time as a clock, which the menu bar item and the pill show: `0:07`, `12:34`, `1:02:03`.
 * Negative time, as a render reading a clock from before a start can, shows as `0:00`.
 */
export const clock = (duration: Duration.Duration): string => {
  const total = Math.max(0, Math.floor(Duration.toSeconds(duration)));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
};

/** A session runs at least this long before it ends by itself, */
export const sessionLength = Duration.hours(8);
/** and never sooner than this after its last capture. */
export const captureGrace = Duration.hours(1);

/**
 * When `length` of the session's unpaused time has passed since `from`, which is outside its
 * pauses; null if a pause still open comes first.
 */
const afterUnpaused = (
  session: Session,
  from: DateTime.Utc,
  length: Duration.Duration,
): DateTime.Utc | null => {
  let at: DateTime.Utc | null = DateTime.addDuration(from, length);
  for (const { startedAt, endedAt } of session.pauses) {
    if (at === null || !DateTime.isLessThan(startedAt, at) || DateTime.isLessThan(startedAt, from))
      continue;
    at = endedAt === null ? null : DateTime.addDuration(at, DateTime.distance(startedAt, endedAt));
  }
  return at;
};

/**
 * When an active session ends by itself: `sessionLength` of unpaused time after it started, or
 * `captureGrace` of it after the last of `captures` (when screenshots were taken and clips started
 * or stopped), whichever is later. Null while a pause holds it back: a paused session never ends
 * by itself.
 */
export const autoEndAt = (
  session: Session,
  captures: ReadonlyArray<DateTime.Utc>,
): DateTime.Utc | null =>
  captures.reduce<DateTime.Utc | null>(
    (end, at) => {
      const after = afterUnpaused(session, at, captureGrace);
      return end === null || after === null ? null : DateTime.max(end, after);
    },
    afterUnpaused(session, session.startedAt, sessionLength),
  );

/** A session is active or waiting for its log, so another can't start. */
export class SessionAlreadyOpen extends Schema.TaggedError<
  SessionAlreadyOpen,
  { readonly brand: unique symbol }
>()("SessionAlreadyOpen", { sessionId: SessionId }) {}

export class NoActiveSession extends Schema.TaggedError<
  NoActiveSession,
  { readonly brand: unique symbol }
>()("NoActiveSession", {}) {}

/** No session is waiting for its log: the pill is not in logging mode. */
export class NoEndedSession extends Schema.TaggedError<
  NoEndedSession,
  { readonly brand: unique symbol }
>()("NoEndedSession", {}) {}
