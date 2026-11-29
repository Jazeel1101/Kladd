import { useAtomValue } from "@effect/atom-react";
import { clock, closedLoggingOverlay, elapsed, type WritingTarget } from "@kladd/domain";
import { DateTime } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useRef } from "react";
import { liquidColor } from "../lib/liquid";
import { sessionAtom } from "../session/atoms";
import { loggingOverlayAtom, summaryAtom } from "./atoms";
import { Summary } from "./Summary";

/** Where the student writes, as the app adapter reports it: "Microsoft OneNote › Uke 3". */
const where = ({ app, document }: WritingTarget): string => {
  const parts = [app, document].filter((part) => part !== null);
  return parts.length === 0 ? "Finner ikke hvor du skriver" : `Følger: ${parts.join(" › ")}`;
};

/** The session's time and where the student writes, over the panel's title. */
const Header = ({
  title,
  time,
  target,
}: {
  readonly title: string;
  readonly time: string | null;
  readonly target: WritingTarget;
}) => (
  <header className="flex shrink-0 flex-col gap-1 px-4 pt-3.5 pb-3 select-none">
    <p className="flex min-w-0 items-center gap-2 text-[11.5px] text-zinc-500">
      {time !== null && (
        <span className="flex shrink-0 items-center gap-1.5 font-semibold text-zinc-300 tabular-nums">
          <span className="size-1.5 rounded-full bg-zinc-500" aria-hidden />
          {time}
        </span>
      )}
      <span className="truncate">{where(target)}</span>
    </p>
    <h1 className="text-[14px] font-semibold tracking-[-0.01em] text-zinc-50">{title}</h1>
  </header>
);

const Setting = ({ title, text }: { readonly title: string; readonly text: string }) => (
  <li className="flex flex-col gap-1 rounded-2xl border border-white/5 bg-white/5 px-3.5 py-3">
    <div className="flex items-center justify-between gap-2">
      <p className="font-medium text-zinc-100">{title}</p>
      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-zinc-400">
        Kommer snart
      </span>
    </div>
    <p className="text-zinc-400">{text}</p>
  </li>
);

/** The log's settings, swapped in for the summary by the pill's settings button. */
const LogSettings = () => (
  <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-3 leading-relaxed">
    <Setting title="Språkmodell" text="Hvilken modell som skriver loggen." />
    <Setting
      title="Nøkkel eller abonnement"
      text="Din egen nøkkel eller ditt abonnement. Den blir på denne Macen, og loggen går bare dit."
    />
  </ul>
);

/**
 * LoggingOverlay (GLOSSARY: "loggeoverlegg"): the ended session's summary, which the student writes
 * their log from, in the capsule's style. Core opens its window beside the app the student writes
 * in, exactly the panel's size, so it has no empty, click-through parts. Fixed in size; the summary
 * scrolls inside it. It never takes keyboard focus. The pill's settings button swaps in the log's
 * settings, and its Summary and Done close it, so it has no close button.
 */
export const LoggingOverlay = () => {
  const now = useAtomValue(loggingOverlayAtom);
  const state = AsyncResult.isSuccess(now) ? now.value : closedLoggingOverlay;
  const summary = useAtomValue(summaryAtom);
  const opened = useAtomValue(sessionAtom);
  const session = AsyncResult.isSuccess(opened) ? opened.value : null;
  // An ended session's time no longer runs.
  const time = session === null ? null : clock(elapsed(session, DateTime.nowUnsafe()));
  const panel = useRef<HTMLElement>(null);

  // Fades in each time it opens. Only transform and opacity animate, so the compositor runs it.
  useEffect(() => {
    if (!state.open || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    panel.current?.animate(
      [
        { transform: "scale(0.97)", opacity: 0 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 180, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
    );
  }, [state.open]);

  return (
    <section
      ref={panel}
      className="flex h-screen w-screen flex-col overflow-hidden rounded-[18px] border border-white/10 text-[12.5px] text-zinc-300 antialiased"
      style={{ background: liquidColor }}
    >
      <Header
        title={state.panel === "summary" ? "Oppsummering" : "Innstillinger for loggen"}
        time={time}
        target={state.target}
      />
      <div className="h-px shrink-0 bg-white/10" aria-hidden />
      {state.panel === "summary" ? (
        <Summary summary={AsyncResult.isSuccess(summary) ? summary.value : null} />
      ) : (
        <LogSettings />
      )}
    </section>
  );
};
