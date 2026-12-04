import type { ReactNode } from "react";
import logo from "../../../../logo/variants/kladd-logo-white.svg";

/** What can't be compromised on (AGENTS.md). */
const principles = ["Overlays only", "Nothing leaves the Mac", "Light", "Recording never breaks"];

/** The canvas's cover: the logo, the pill as the app draws it, and the pages that follow. */
export const Cover = ({
  pages,
  pills,
}: {
  readonly pages: ReadonlyArray<string>;
  readonly pills: ReactNode;
}) => (
  <div className="grid size-full grid-cols-[838px_1fr] font-sans">
    <div className="flex flex-col bg-card p-[72px] text-foreground">
      <p className="font-mono text-[13px] text-muted-foreground">UI states · macOS first</p>
      <div className="flex flex-1 flex-col items-start justify-center gap-10">{pills}</div>
      <img src={logo} alt="Kladd" className="h-[84px] self-start" />
      <p className="mt-6 text-[19px] text-muted-foreground">
        Records the work. Helps write the log.
      </p>
    </div>
    <div className="flex flex-col bg-white p-[72px] text-zinc-900">
      <p className="font-mono text-[13px] text-zinc-500">Contents</p>
      <ol className="mt-4 border-t border-zinc-200">
        {pages.map((page) => (
          <li
            key={page}
            className="flex h-11 items-center gap-12 border-b border-zinc-200 text-[15px]"
          >
            <span className="w-6 font-mono text-[12px] text-zinc-500">{page.slice(0, 2)}</span>
            {page.slice(3)}
          </li>
        ))}
      </ol>
      <ul className="mt-auto flex flex-wrap gap-2">
        {principles.map((p) => (
          <li key={p} className="rounded-full border border-zinc-200 px-3 py-1.5 text-[13px]">
            {p}
          </li>
        ))}
      </ul>
    </div>
  </div>
);
