import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Copy, Download, Share2 } from "lucide-react";
import { Modal, PlayingCard } from "./components";
import { linkedHands } from "./journal";
import type { LeakDrillProgressMap } from "./leak-drills";
import type { LeakTarget } from "./leak-finder";
import { PostSessionLeaks, usePostSessionLeaks } from "./PostSessionLeaks";
import { recapHome, recapLeakLabel, recapShareURL, recapStats, recapTopLeak, recapWithoutLink } from "./session-recap";
import type { SessionRecap } from "./session-recap";
import { sessionCard } from "./share-card";
import type { PokerSession, SavedHand } from "./types";

export function SessionRecapPreview({ recap }: { recap: SessionRecap }) {
  return (
    <article className="recap-preview" aria-label="River session recap card">
      <div className="recap-brand"><strong>♠ river.</strong><span className="eyebrow">Session recap</span></div>
      <p className="eyebrow">{recap.stakes}</p>
      <h3>{recap.title}</h3>
      <p className="recap-date">{recap.date}</p>
      <div className="recap-result">
        <p className="eyebrow">Net P&amp;L</p>
        <strong className={recap.negative ? "negative" : "positive"}>{recap.netLabel}</strong>
        <dl>{recapStats(recap).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </div>
      <div className="recap-leak">
        <p className="eyebrow">Top leak patched</p>
        <strong>{recapLeakLabel(recap)}</strong>
      </div>
      {recap.keyHand && (
        <div className="recap-key">
          <div className="saved-cards">
            {recap.keyHand.table.hero.map((card, i) => <PlayingCard key={i} card={card} small />)}
          </div>
          <p className="eyebrow">{recap.url ? "Playable key hand" : "Biggest-pot hand"}</p>
        </div>
      )}
      <a className="recap-home" href={recapHome} target="_blank" rel="noreferrer">{recapHome}</a>
    </article>
  );
}

const filename = "river-session-recap.png";
export function SessionRecapDialog({ session, hands, leakProgress, onClose, onDrill }: {
  session: PokerSession; hands: SavedHand[]; leakProgress: LeakDrillProgressMap;
  onClose: () => void; onDrill: (target: LeakTarget) => void;
}) {
  const linked = useMemo(() => linkedHands(session, hands), [session, hands]);
  const report = usePostSessionLeaks(linked);
  const fallback = useMemo(() => recapWithoutLink(session, hands), [session, hands]);
  const [checked, setChecked] = useState<{ fallback: SessionRecap; recap?: SessionRecap }>();
  useEffect(() => {
    if (!fallback.keyHand) return;
    let worker: Worker | undefined;
    const finish = (recap?: SessionRecap) => {
      setChecked({ fallback, recap: recap?.url ? recap : undefined });
      worker?.terminate();
    };
    try {
      worker = new Worker(new URL("./session-recap.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }) => finish(data);
      worker.onerror = () => finish();
      worker.onmessageerror = () => finish();
      worker.postMessage({ session, hands });
    } catch {
      finish();
    }
    return () => worker?.terminate();
  }, [fallback, session, hands]);
  const result = checked?.fallback === fallback ? checked : undefined;
  const base = result?.recap ?? fallback;
  const top = report?.leaks[0];
  const recap = useMemo(() => ({
    ...base,
    topLeak: top ? recapTopLeak(top, leakProgress) : !report ? "Checking reviewed hands…" : report.error ? "Analysis unavailable" : undefined,
  }), [base, top, leakProgress, report]);
  return (
    <Modal title="Share session recap" eyebrow="The session journal" onClose={onClose}>
      <SessionRecapContent recap={recap} checkingLink={!!fallback.keyHand && !result} preparingLeaks={!report} />
      <PostSessionLeaks report={report} onDrill={onDrill} />
    </Modal>
  );
}

export function SessionRecapContent({ recap, checkingLink, preparingLeaks = false }: {
  recap: SessionRecap; checkingLink: boolean; preparingLeaks?: boolean;
}) {
  const [exported, setExported] = useState<{ recap: SessionRecap; file: File; src: string }>();
  const image = exported?.recap === recap ? exported : undefined;
  const [message, setMessage] = useState("");
  const shareURL = recapShareURL(recap);
  const linkLabel = recap.url || checkingLink ? "key-hand link" : "River link";
  useEffect(() => {
    if (preparingLeaks || checkingLink) return;
    let active = true, src: string | undefined;
    sessionCard(recap).then((blob) => {
      if (!active) return;
      src = URL.createObjectURL(blob);
      setExported({ recap, file: new File([blob], filename, { type: "image/png" }), src });
    }).catch(() => { if (active) setMessage("Could not create the recap PNG in this browser."); });
    return () => { active = false; if (src) URL.revokeObjectURL(src); };
  }, [recap, preparingLeaks, checkingLink]);
  const share = async (file: File) => {
    try {
      await navigator.share({
        files: [file],
        title: "River session recap",
        text: `${recap.stakes} · ${recap.netLabel} net P&L · ${recap.duration} · River accuracy: ${recap.adviceMatch}`,
        url: shareURL,
      });
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setMessage(`Sharing is unavailable. Download the PNG and copy the ${linkLabel} instead.`);
      }
    }
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareURL);
      setMessage("Link copied.");
    } catch {
      setMessage(`Select and copy the ${linkLabel} below.`);
    }
  };
  return (
    <>
      <SessionRecapPreview recap={recap} />
      <div className="recap-actions">
        {image && typeof navigator.share === "function" && navigator.canShare?.({ files: [image.file] }) && (
          <button className="primary-button" disabled={checkingLink} onClick={() => void share(image.file)}>
            <Share2 size={16} /> Share recap
          </button>
        )}
        {image ? (
          <a className="secondary-button" href={image.src} download={filename}><Download size={16} /> Download PNG</a>
        ) : <span className="muted">{message ? "PNG unavailable" : "Preparing PNG…"}</span>}
        <button className="secondary-button" disabled={checkingLink} onClick={() => void copyLink()}>
          <Copy size={16} /> Copy {linkLabel}
        </button>
      </div>
      {checkingLink ? <p className="muted" role="status">Checking for a playable key hand…</p> : (
        <div className="recap-link">
          {recap.url
            ? <a className="text-button" href={recap.url} target="_blank" rel="noreferrer">Play the key hand <ArrowUpRight size={16} /></a>
            : <p className="muted">No key-hand link available.</p>}
          <input aria-label={recap.url ? "Key-hand link" : "River link"} value={shareURL} readOnly onFocus={(event) => event.currentTarget.select()} />
        </div>
      )}
      <p className="recap-status" role="status">{message}</p>
    </>
  );
}
