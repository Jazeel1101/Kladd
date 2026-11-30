import { appName, menuEntries, type MenuState } from "@kladd/domain";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import trayIdle from "../../../desktop/assets/trayTemplate@2x.png";
import trayRecording from "../../../desktop/assets/trayRecordingTemplate@2x.png";

/* The Mac around Kladd on the design canvas: the menu bar with Kladd's item, its native menu, and
   the app the student writes in. Kladd's own windows go on it as the app renders them. */

const bar = 28;

/** macOS's names for the keys in an Electron accelerator. */
const keys = (accelerator: string) =>
  accelerator
    .split("+")
    .map((key) => ({ Control: "⌃", Shift: "⇧", Alt: "⌥", Command: "⌘" })[key] ?? key)
    .join("");

/** Kladd's native menu, from the same entries the app builds it from. */
const NativeMenu = ({ state }: { readonly state: MenuState }) => (
  <div className="absolute top-[26px] left-1/2 z-20 -translate-x-1/2 w-[240px] rounded-[10px] border border-black/10 bg-[#ececec]/95 p-[5px] text-[13px] text-black shadow-[0_10px_30px_rgb(0_0_0/0.25)] backdrop-blur">
    {menuEntries(state).map((entry, i) =>
      entry === "separator" ? (
        <div key={i} className="mx-2.5 my-[5px] h-px bg-black/10" />
      ) : (
        <div
          key={i}
          className={cn(
            "flex h-[22px] items-center justify-between rounded-[5px] px-2.5",
            entry.action === undefined && "text-black/35",
          )}
        >
          {entry.label}
          {entry.accelerator !== undefined && (
            <span className="text-black/45">{keys(entry.accelerator)}</span>
          )}
        </div>
      ),
    )}
  </div>
);

/** The macOS menu bar with the writing app's menus and Kladd's item, its menu open if given. */
export const MenuBar = ({
  recording,
  menu,
}: {
  readonly recording: boolean;
  readonly menu?: MenuState;
}) => (
  <div
    className="relative z-10 flex shrink-0 items-center gap-4 bg-[#e9e9eb]/90 px-3.5 text-[13px] text-black"
    style={{ height: bar }}
  >
    <b>OneNote</b>
    {["Fil", "Rediger", "Vis", "Sett inn", "Vindu", "Hjelp"].map((name) => (
      <span key={name}>{name}</span>
    ))}
    <span className="ms-auto flex items-center gap-4">
      <span
        className="relative flex h-[22px] items-center rounded-[5px] px-1.5 data-[open]:bg-black/10"
        data-open={menu === undefined ? undefined : ""}
      >
        <img src={recording ? trayRecording : trayIdle} alt={appName} className="h-4" />
        {menu !== undefined && <NativeMenu state={menu} />}
      </span>
      <span>man. 30. nov. 10:42</span>
    </span>
  </div>
);

/** The app the student writes the log in, with this week's page open. */
export const WritingApp = ({ className }: { readonly className?: string }) => (
  <div
    className={cn(
      "absolute flex flex-col overflow-hidden rounded-[10px] bg-white text-[12px] text-zinc-800 shadow-[0_18px_40px_rgb(0_0_0/0.22)]",
      className,
    )}
  >
    <div className="flex h-8 shrink-0 items-center gap-1.5 border-b border-zinc-200 bg-zinc-50 px-3">
      {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
        <span key={c} className="size-3 rounded-full" style={{ background: c }} />
      ))}
      <span className="mx-auto text-zinc-500">Uke 48 – Logg</span>
    </div>
    <div className="flex flex-col gap-3 p-6">
      <h1 className="text-[20px] font-semibold">Trappekobling</h1>
      <p className="text-zinc-500">Elektrofag · mandag 30. november</p>
      <p>I dag koblet jeg en trappekobling med to vekselbrytere.</p>
      <span className="h-4 w-px animate-pulse bg-zinc-800" />
    </div>
  </div>
);

/** A Mac screen: the menu bar over a plain desktop, with whatever is on it. */
export const Desktop = ({
  recording,
  menu,
  children,
}: {
  readonly recording: boolean;
  readonly menu?: MenuState;
  readonly children?: ReactNode;
}) => (
  <div className="relative flex size-full flex-col overflow-hidden bg-[#c7c9cf] font-sans">
    <MenuBar recording={recording} {...(menu === undefined ? {} : { menu })} />
    <div className="relative flex-1">{children}</div>
  </div>
);

/** The native error dialog a failed action shows, titled "Kladd". */
export const ErrorBox = ({ message }: { readonly message: string }) => (
  <div className="absolute top-24 left-1/2 flex w-[260px] -translate-x-1/2 flex-col items-center gap-2.5 rounded-[12px] bg-[#ececec] p-4 text-center text-[11px] text-black shadow-[0_18px_40px_rgb(0_0_0/0.28)]">
    <img src={trayIdle} alt="" className="size-10 rounded-[9px] bg-white p-2" />
    <b className="text-[13px]">{appName}</b>
    <p>{message}</p>
    <span className="mt-1 w-full rounded-[6px] bg-[#3b82f6] py-1 text-[13px] text-white">OK</span>
  </div>
);
