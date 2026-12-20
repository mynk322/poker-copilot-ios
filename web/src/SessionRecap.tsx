import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Copy, Download, Share2 } from "lucide-react";
import { Modal, PlayingCard } from "./components";
import { recapStats, recapWithoutLink } from "./session-recap";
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
      {recap.keyHand && (
        <div className="recap-key">
          <div className="saved-cards">
            {recap.keyHand.table.hero.map((card, i) => <PlayingCard key={i} card={card} small />)}
          </div>
          <div>
            <p className="eyebrow">{recap.url ? "Key hand · Pot" : "Biggest pot"}</p>
            <strong>{recap.pot}</strong>
          </div>
        </div>
      )}
    </article>
  );
}

const filename = "river-session-recap.png";
export function SessionRecapDialog({ session, hands, onClose }: {
  session: PokerSession; hands: SavedHand[]; onClose: () => void;
}) {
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
      worker.postMessage({ session, hands, base: window.location.href });
    } catch {
      finish();
    }
    return () => worker?.terminate();
  }, [fallback, session, hands]);
  const result = checked?.fallback === fallback ? checked : undefined;
  const recap = result?.recap ?? fallback;
  return (
    <Modal title="Share session recap" eyebrow="The session journal" onClose={onClose}>
      <SessionRecapContent recap={recap} checkingLink={!!fallback.keyHand && !result} />
    </Modal>
  );
}

export function SessionRecapContent({ recap, checkingLink }: { recap: SessionRecap; checkingLink: boolean }) {
  const [exported, setExported] = useState<{ recap: SessionRecap; file: File; src: string }>();
  const image = exported?.recap === recap ? exported : undefined;
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true, src: string | undefined;
    sessionCard(recap).then((blob) => {
      if (!active) return;
      src = URL.createObjectURL(blob);
      setExported({ recap, file: new File([blob], filename, { type: "image/png" }), src });
    }).catch(() => { if (active) setMessage("Could not create the recap PNG in this browser."); });
    return () => { active = false; if (src) URL.revokeObjectURL(src); };
  }, [recap]);
  const share = async (file: File) => {
    try {
      await navigator.share({
        files: [file],
        title: "River session recap",
        text: `${recap.stakes} · ${recap.netLabel} net P&L · ${recap.duration} · Advice match: ${recap.adviceMatch}`,
        ...(recap.url && { url: recap.url }),
      });
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setMessage("Sharing is unavailable. Download the PNG and copy the key-hand link instead.");
      }
    }
  };
  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Key-hand link copied.");
    } catch {
      setMessage("Select and copy the key-hand link below.");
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
        {(recap.url || checkingLink) && (
          <button className="secondary-button" disabled={checkingLink} onClick={() => void copyLink(recap.url!)}>
            <Copy size={16} /> Copy key-hand link
          </button>
        )}
      </div>
      {recap.url ? (
        <div className="recap-link">
          <a className="text-button" href={recap.url} target="_blank" rel="noreferrer">Play the key hand <ArrowUpRight size={16} /></a>
          <input aria-label="Key-hand link" value={recap.url} readOnly onFocus={(event) => event.currentTarget.select()} />
        </div>
      ) : checkingLink ? <p className="muted" role="status">Checking for a playable key hand…</p>
        : <p className="muted">No key-hand link available.</p>}
      <p className="recap-status" role="status">{message}</p>
    </>
  );
}
