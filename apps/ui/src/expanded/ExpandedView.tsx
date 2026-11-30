import { useAtomValue } from "@effect/atom-react";
import { screenshotUrl } from "@kladd/contract";
import { type PastSession, elapsed, sessionState } from "@kladd/domain";
import { DateTime, Duration } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useContext } from "react";
import { AspectRatio, AspectRatioImage } from "../components/keyframery/aspect-ratio";
import { Badge } from "../components/keyframery/badge";
import { Empty, EmptyHeader, EmptyTitle } from "../components/keyframery/empty";
import { OverlayShell } from "../lib/OverlayShell";
import { CapturesContext } from "../logging/Captures";
import { pastSessionsAtom } from "../session/atoms";

const when = new Intl.DateTimeFormat("nb-NO", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** "1 t 25 min", or "12 min". */
const length = (session: PastSession["session"]): string => {
  const minutes = Math.round(Duration.toMinutes(elapsed(session, session.startedAt)));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} t ${minutes % 60} min` : `${minutes} min`;
};

/** How many screenshots a row shows; the rest are counted. */
const shown = 4;

const SessionRow = ({ past }: { readonly past: PastSession }) => {
  const { session, screenshots, clips } = past;
  const { src } = useContext(CapturesContext);
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold text-foreground">
          {when.format(DateTime.toDateUtc(session.startedAt))}
        </p>
        {sessionState(session) !== "logged" && <Badge>Venter på logg</Badge>}
      </div>
      <p className="text-muted-foreground">
        {length(session)} · {screenshots.length} bilder · {clips} klipp
      </p>
      {screenshots.length > 0 && (
        <div className="flex items-center gap-1.5">
          {screenshots.slice(0, shown).map((shot) => (
            <AspectRatio
              key={shot.id}
              ratio={shot.display.width / shot.display.height}
              className="w-[52px] [--aspect-ratio-radius:6px]"
            >
              <AspectRatioImage src={src(shot)} alt="" loading="lazy" />
            </AspectRatio>
          ))}
          {screenshots.length > shown && (
            <span className="ps-1">+{screenshots.length - shown}</span>
          )}
        </div>
      )}
    </li>
  );
};

/** Past sessions as they look, in the overlays' shell. */
export const PastSessionsView = ({ past }: { readonly past: ReadonlyArray<PastSession> }) => (
  <OverlayShell>
    {past.length === 0 ? (
      <Empty className="h-[368px] p-0">
        <EmptyHeader>
          <EmptyTitle className="text-[12.5px] font-normal text-muted-foreground">
            Ingen økter ennå
          </EmptyTitle>
        </EmptyHeader>
      </Empty>
    ) : (
      <ul className="flex flex-col gap-4">
        {past.map((p) => (
          <SessionRow key={p.session.id} past={p} />
        ))}
      </ul>
    )}
  </OverlayShell>
);

const captures = { src: screenshotUrl, copy: () => {} };

/** ExpandedView: the ended sessions, newest first, opened and hidden from the menu. */
export const ExpandedView = () => {
  const result = useAtomValue(pastSessionsAtom);
  return (
    <CapturesContext value={captures}>
      <PastSessionsView past={AsyncResult.isSuccess(result) ? result.value : []} />
    </CapturesContext>
  );
};
