import { useEffect, useState } from "react";
import { ArrowUpRight, Copy, Download, Share2 } from "lucide-react";
import { Modal, PlayingCard } from "./components";
import { recapStats } from "./session-recap";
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
  const [recap, setRecap] = useState<SessionRecap>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const worker = new Worker(new URL("./session-recap.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => setRecap(data);
    worker.onerror = () => setError(true);
    worker.postMessage({ session, hands, base: window.location.href });
    return () => worker.terminate();
  }, [session, hands]);
  return (
    <Modal title="Share session recap" eyebrow="The session journal" onClose={onClose}>
      {recap ? <SessionRecapContent recap={recap} /> : (
        <p className="muted" role="status">{error ? "Could not prepare the recap." : "Preparing session recap…"}</p>
      )}
    </Modal>
  );
}

function SessionRecapContent({ recap }: { recap: SessionRecap }) {
  const [image, setImage] = useState<{ file: File; src: string }>();
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true, src: string | undefined;
    setImage(undefined);
    sessionCard(recap).then((blob) => {
      if (!active) return;
      src = URL.createObjectURL(blob);
      setImage({ file: new File([blob], filename, { type: "image/png" }), src });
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
          <button className="primary-button" onClick={() => void share(image.file)}><Share2 size={16} /> Share recap</button>
        )}
        {image ? (
          <a className="secondary-button" href={image.src} download={filename}><Download size={16} /> Download PNG</a>
        ) : <span className="muted">{message ? "PNG unavailable" : "Preparing PNG…"}</span>}
        {recap.url && <button className="secondary-button" onClick={() => void copyLink(recap.url!)}><Copy size={16} /> Copy key-hand link</button>}
      </div>
      {recap.url ? (
        <div className="recap-link">
          <a className="text-button" href={recap.url} target="_blank" rel="noreferrer">Play the key hand <ArrowUpRight size={16} /></a>
          <input aria-label="Key-hand link" value={recap.url} readOnly onFocus={(event) => event.currentTarget.select()} />
        </div>
      ) : <p className="muted">No playable linked hand to share.</p>}
      <p className="recap-status" role="status">{message}</p>
    </>
  );
}
