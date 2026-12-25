import { useEffect, useId, useState } from "react";
import { Zap } from "lucide-react";
import { LEAK_PREVIEW_LIMIT } from "./leak-finder";
import type { LeakTarget, SessionLeak } from "./leak-finder";
import { formatSignedBB } from "./leak-drills";
import { STREETS } from "./types";
import type { SavedHand } from "./types";

type LeakReport = { leaks: SessionLeak[]; error?: boolean };
const EMPTY_REPORT: LeakReport = { leaks: [] };

export function usePostSessionLeaks(hands: readonly SavedHand[]) {
  const [result, setResult] = useState<{ hands: readonly SavedHand[]; report: LeakReport }>();
  const hasMistake = hands.some((h) => h.actualAction && h.advice && h.actualAction !== h.advice.action);
  useEffect(() => {
    if (!hasMistake) return;
    let worker: Worker | undefined;
    const finish = (report: LeakReport) => {
      worker?.terminate();
      setResult({ hands, report });
    };
    const fail = () => finish({ leaks: [], error: true });
    try {
      worker = new Worker(new URL("./leak-finder.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<LeakReport>) => finish(data);
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.postMessage(hands);
    } catch {
      fail();
    }
    return () => worker?.terminate();
  }, [hands, hasMistake]);
  return !hasMistake ? EMPTY_REPORT : result?.hands === hands ? result.report : undefined;
}

export function PostSessionLeaks({ report, onDrill }: {
  report?: LeakReport;
  onDrill: (target: LeakTarget) => void;
}) {
  const heading = useId();
  const top = report?.leaks.slice(0, LEAK_PREVIEW_LIMIT) ?? [];
  return (
    <section className="post-session-leaks" aria-labelledby={heading}>
      <h3 id={heading}>Post-Session Leak Finder</h3>
      {!report ? <p className="muted" role="status">Checking reviewed hands for leaks…</p>
        : report.error ? <p className="muted" role="status">Could not analyze these hands.</p>
        : !top.length ? <p className="muted">No leaks found. Record your actions on saved hands with River advice to see where your decisions differ.</p>
        : <>
          <ul>
            {top.map((leak) => (
              <li key={leak.id}>
                <div>
                  <p className="eyebrow">{STREETS[leak.street]}</p>
                  <strong>{leak.title}</strong>
                  <p className="muted">{leak.mistakes} of {leak.reviewed} reviewed {leak.reviewed === 1 ? "hand" : "hands"}</p>
                  <p><strong className="positive">{formatSignedBB(leak.estimatedBB)}</strong> estimated EV saved{leak.fallbackCount ? "*" : ""}</p>
                  {!leak.spot && <p className="muted">Practice a similar spot (original not playable).</p>}
                </div>
                <button className="primary-button" onClick={() => onDrill(leak)}>
                  <Zap size={15} /> Drill This Leak Now
                </button>
              </li>
            ))}
          </ul>
          {top.some((leak) => leak.fallbackCount > 0) && <p className="muted">* Includes a benchmark of up to 1 BB per mistake that couldn’t be priced.</p>}
        </>}
    </section>
  );
}
