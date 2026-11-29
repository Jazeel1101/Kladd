import { assert, describe, it } from "@effect/vitest";
import { DateTime, Duration } from "effect";
import {
  Session,
  SessionId,
  autoEndAt,
  clock,
  elapsed,
  endSession,
  isPaused,
  logSession,
  pauseSession,
  resumeSession,
  sessionState,
} from "./Session";

const at = (iso: string) => DateTime.makeUnsafe(iso);

const session = new Session({
  id: SessionId.make("session-1"),
  mode: "manual",
  startedAt: at("2026-01-01T08:00:00Z"),
  endedAt: null,
  loggedAt: null,
  pauses: [],
});

/** The session, paused from `from` to `to` (still paused with `to` null). */
const pausedBetween = (from: string, to: string | null) => {
  const paused = pauseSession(session, at(from));
  return to === null ? paused : resumeSession(paused, at(to));
};

describe("clock", () => {
  it("shows minutes and seconds, and hours once there are any", () => {
    assert.strictEqual(clock(Duration.seconds(7)), "0:07");
    assert.strictEqual(clock(Duration.seconds(12 * 60 + 34)), "12:34");
    assert.strictEqual(clock(Duration.seconds(3600 + 2 * 60 + 3)), "1:02:03");
  });

  it("shows time from before a start as 0:00", () => {
    assert.strictEqual(clock(Duration.millis(-1500)), "0:00");
  });
});

describe("elapsed", () => {
  it("measures time since the session started, until it ended", () => {
    const now = at("2026-01-01T08:05:00Z");
    assert.isTrue(Duration.equals(elapsed(session, now), Duration.minutes(5)));
    const ended = endSession(session, at("2026-01-01T08:02:00Z"));
    assert.isTrue(Duration.equals(elapsed(ended, now), Duration.minutes(2)));
  });

  it("leaves out pauses, and stands still during one", () => {
    const paused = pausedBetween("2026-01-01T08:10:00Z", null);
    const during = (iso: string) => Duration.toMinutes(elapsed(paused, at(iso)));
    assert.strictEqual(during("2026-01-01T08:10:00Z"), 10);
    assert.strictEqual(during("2026-01-01T09:00:00Z"), 10);
    const resumed = resumeSession(paused, at("2026-01-01T09:00:00Z"));
    assert.strictEqual(Duration.toMinutes(elapsed(resumed, at("2026-01-01T09:05:00Z"))), 15);
    const ended = endSession(resumed, at("2026-01-01T09:20:00Z"));
    assert.strictEqual(Duration.toMinutes(elapsed(ended, at("2026-01-01T12:00:00Z"))), 30);
  });
});

describe("pauses", () => {
  it("pause opens one pause, which resume ends; pausing twice or resuming unpaused changes nothing", () => {
    const paused = pauseSession(session, at("2026-01-01T09:00:00Z"));
    assert.isTrue(isPaused(paused));
    assert.strictEqual(pauseSession(paused, at("2026-01-01T09:05:00Z")), paused);
    const resumed = resumeSession(paused, at("2026-01-01T09:30:00Z"));
    assert.isFalse(isPaused(resumed));
    assert.deepStrictEqual(resumed.pauses, [
      { startedAt: at("2026-01-01T09:00:00Z"), endedAt: at("2026-01-01T09:30:00Z") },
    ]);
    assert.deepStrictEqual(
      resumeSession(resumed, at("2026-01-01T10:00:00Z")).pauses,
      resumed.pauses,
    );
    assert.strictEqual(sessionState(paused), "active");
  });

  it("ending a paused session ends its pause too", () => {
    const ended = endSession(
      pausedBetween("2026-01-01T09:00:00Z", null),
      at("2026-01-01T09:20:00Z"),
    );
    assert.isFalse(isPaused(ended));
    assert.deepStrictEqual(ended.pauses.at(-1)?.endedAt, at("2026-01-01T09:20:00Z"));
  });
});

describe("sessionState", () => {
  it("is active, then ended, then logged", () => {
    assert.strictEqual(sessionState(session), "active");
    const ended = endSession(session, at("2026-01-01T09:00:00Z"));
    assert.strictEqual(sessionState(ended), "ended");
    const logged = logSession(ended, at("2026-01-01T09:10:00Z"));
    assert.strictEqual(sessionState(logged), "logged");
  });
});

describe("autoEndAt", () => {
  it("is 8 hours after the start without captures", () => {
    assert.deepStrictEqual(autoEndAt(session, []), at("2026-01-01T16:00:00Z"));
  });

  it("is 8 hours after the start when the last capture was more than an hour before", () => {
    assert.deepStrictEqual(
      autoEndAt(session, [at("2026-01-01T09:00:00Z"), at("2026-01-01T14:59:00Z")]),
      at("2026-01-01T16:00:00Z"),
    );
  });

  it("is an hour after a later capture, whatever order the captures come in", () => {
    assert.deepStrictEqual(
      autoEndAt(session, [at("2026-01-01T16:30:00Z"), at("2026-01-01T09:00:00Z")]),
      at("2026-01-01T17:30:00Z"),
    );
  });

  it("moves later by each pause, and is null while one holds the session", () => {
    const lunch = pausedBetween("2026-01-01T11:00:00Z", "2026-01-01T12:00:00Z");
    assert.deepStrictEqual(autoEndAt(lunch, []), at("2026-01-01T17:00:00Z"));
    assert.strictEqual(autoEndAt(pausedBetween("2026-01-01T11:00:00Z", null), []), null);
  });

  it("is null while paused, even an hour after the last capture", () => {
    const paused = pausedBetween("2026-01-01T15:30:00Z", null);
    assert.strictEqual(autoEndAt(paused, [at("2026-01-01T15:20:00Z")]), null);
  });

  it("counts the grace after a capture in unpaused time", () => {
    const lunch = pausedBetween("2026-01-01T16:30:00Z", "2026-01-01T17:00:00Z");
    // 8 h from 08:00 runs out at 16:30, in the pause; the capture's hour runs 16:00–16:30, then 17:00–17:30.
    assert.deepStrictEqual(
      autoEndAt(lunch, [at("2026-01-01T16:00:00Z")]),
      at("2026-01-01T17:30:00Z"),
    );
  });
});
