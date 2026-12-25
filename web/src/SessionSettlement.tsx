import { useEffect, useMemo, useState } from "react";
import { Download, Plus, Share2, Trash2 } from "lucide-react";
import { Modal, PlayingCard } from "./components";
import { journalMoney, parseMoney } from "./journal";
import { readRegulars } from "./presets";
import { recapHome, recapWithoutLink } from "./session-recap";
import { sessionSettlement, settlementLines } from "./session-settlement";
import type { SessionSettlement } from "./session-settlement";
import { settlementCard } from "./share-card";
import { SYMBOLS, localId } from "./types";
import type { PokerSession, SavedHand, SessionPlayer } from "./types";

export type SettlementPlayerDraft = {
  id: string;
  name: string;
  buyIn: string;
  rebuys: string;
  cashOut: string;
};

export function parseSettlementPlayers(players: SettlementPlayerDraft[]) {
  const parsed: SessionPlayer[] = [];
  for (const { id, name, buyIn, rebuys, cashOut } of players) {
    const buyInCents = parseMoney(buyIn);
    const rebuysCents = rebuys.trim() ? parseMoney(rebuys) : 0;
    const cashOutCents = parseMoney(cashOut);
    if (!buyInCents || rebuysCents === undefined || cashOutCents === undefined) return;
    parsed.push({ id, name, buyInCents, rebuysCents: rebuysCents || undefined, cashOutCents });
  }
  return parsed;
}

export function SettlementEditor({ host, onHost, players, onPlayers, currency, settlement }: {
  host: string;
  onHost: (name: string) => void;
  players: SettlementPlayerDraft[];
  onPlayers: (players: SettlementPlayerDraft[]) => void;
  currency: string;
  settlement?: SessionSettlement;
}) {
  const [regulars] = useState(readRegulars);
  const [name, setName] = useState("");
  const taken = new Set([host, ...players.map((player) => player.name)].map((value) => value.trim().toLowerCase()));
  const available = regulars.filter((regular) =>
    !players.some((player) => player.id === regular.id) && !taken.has(regular.name.trim().toLowerCase()));
  const addPlayer = (playerName: string, id: string = localId()) => {
    onPlayers([...players, { name: playerName.trim().slice(0, 30), id, buyIn: "", rebuys: "", cashOut: "" }]);
  };
  const guestName = name.trim();
  const canAddGuest = guestName.length > 0 && !taken.has(guestName.toLowerCase());
  const addGuest = () => {
    if (!canAddGuest) return;
    addPlayer(guestName);
    setName("");
  };
  return (
    <fieldset className="settlement-editor">
      <legend>Home-game group settlement</legend>
      <p className="journal-help">Add the other players to split the night. Your own amounts above still feed your bankroll.</p>
      <div className="settlement-add">
        <label className="field">
          <span>Saved Regulars Roster</span>
          <select value="" disabled={!available.length} onChange={(event) => {
            const picked = available.find((regular) => regular.id === event.target.value);
            if (picked) addPlayer(picked.name, picked.id);
          }}>
            <option value="">{available.length ? "Choose a regular" : "No regulars to add"}</option>
            {available.map((regular) => <option key={regular.id} value={regular.id}>{regular.name}</option>)}
          </select>
        </label>
        <div className="settlement-add-name">
          <label className="field">
            <span>Guest name</span>
            <input value={name} maxLength={30} onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                event.preventDefault();
                addGuest();
              }}
            />
          </label>
          <button type="button" className="secondary-button" disabled={!canAddGuest} onClick={addGuest}>
            <Plus size={16} /> Add guest
          </button>
        </div>
      </div>
      {players.length > 0 && (
        <>
          <label className="field">
            <span>Your name for the recap</span>
            <input value={host} maxLength={30} onChange={(event) => onHost(event.target.value)} />
          </label>
          {players.map((player) => (
            <fieldset className="settlement-player" key={player.id}>
              <legend>{player.name}</legend>
              <div className="settlement-amounts">
                {([["buyIn", "Buy-in"], ["rebuys", "Rebuys (optional)"], ["cashOut", "Cash-out"]] as const).map(([key, label]) => (
                  <label className="field" key={key}>
                    <span>{label} · {currency}</span>
                    <input aria-label={`${player.name} ${label} (${currency})`} inputMode="decimal"
                      placeholder={key === "rebuys" ? "0" : undefined} value={player[key]}
                      onChange={(event) => onPlayers(players.map((entry) =>
                        entry.id === player.id ? { ...entry, [key]: event.target.value } : entry))}
                    />
                  </label>
                ))}
                <button type="button" className="icon-button" aria-label={`Remove ${player.name}`}
                  onClick={() => onPlayers(players.filter((entry) => entry.id !== player.id))}>
                  <Trash2 size={16} />
                </button>
              </div>
            </fieldset>
          ))}
          {settlement
            ? <SettlementSummary settlement={settlement} currency={currency} />
            : <p className="journal-help">Enter every buy-in and cash-out (including zero) to check the chip table.</p>}
        </>
      )}
    </fieldset>
  );
}

export function SettlementSummary({ settlement, currency, showPlayers = false }: {
  settlement: SessionSettlement;
  currency: string;
  showPlayers?: boolean;
}) {
  const money = (cents: number) => journalMoney(currency, cents);
  const lines = settlementLines(settlement, currency);
  return (
    <div className="settlement-summary">
      <p className="eyebrow">Chip-table balance</p>
      <dl className="settlement-totals">
        <div><dt>Total in (including rebuys)</dt><dd>{money(settlement.totalIn)}</dd></div>
        <div><dt>Total cash-out</dt><dd>{money(settlement.totalOut)}</dd></div>
      </dl>
      <p className={settlement.difference ? "error" : "positive"} role="status">
        {settlement.difference
          ? `Chip table does not balance: cash-outs are ${money(Math.abs(settlement.difference))} ${settlement.difference > 0 ? "over" : "short"}. Correct the amounts to calculate transfers.`
          : "Chip table balances."}
      </p>
      {showPlayers && <ul className="settlement-lines">
        {settlement.balances.map(({ player, cents }) =>
          <li key={player.id}>{player.name}: {journalMoney(currency, cents, true)} net</li>)}
      </ul>}
      {!settlement.difference && (
        <>
          <p className="eyebrow">Who Owes Whom</p>
          {!!settlement.transfers.length && <p className="journal-help">
            {settlement.transfers.length} {settlement.minimum ? "minimum" : "suggested"} {settlement.transfers.length === 1 ? "transfer" : "transfers"}
            {!settlement.minimum && " · exact minimum unavailable for large groups"}
          </p>}
          <ul className="settlement-lines">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
        </>
      )}
    </div>
  );
}

const title = "Night Settlement + Top Hand Recap";
const filename = "river-night-settlement.png";

export function SettlementRecapDialog({ session, hands, onClose }: {
  session: PokerSession;
  hands: SavedHand[];
  onClose: () => void;
}) {
  const recap = useMemo(() => recapWithoutLink(session, hands), [session, hands]);
  const settlement = useMemo(() => sessionSettlement(session), [session]);
  const lines = useMemo(() => settlementLines(settlement, session.currency), [settlement, session.currency]);
  const topHand = recap.keyHand?.table.hero.flatMap((card) =>
    card ? [`${card[0] === "T" ? "10" : card[0]}${SYMBOLS[card[1]]}`] : []).join(" ");
  const topHandLine = recap.keyHand ? `${topHand || "Cards not recorded"} · ${recap.pot} pot` : "No linked hand";
  const caption = [title, `${recap.title} · ${recap.date} · ${recap.stakes}`,
    ...lines, `Top hand: ${topHandLine}`, recapHome].join("\n");
  const [image, setImage] = useState<{ file: File; url: string }>();
  const [message, setMessage] = useState("");
  const [showText, setShowText] = useState(false);
  useEffect(() => {
    if (settlement.difference) return;
    let active = true, url: string | undefined;
    settlementCard(recap, lines, topHandLine).then((blob) => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setImage({ url, file: new File([blob], filename, { type: "image/png" }) });
    }).catch(() => { if (active) setMessage("Could not create the PNG. You can still share the recap text."); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [recap, lines, settlement.difference, topHandLine]);
  const share = async () => {
    if (settlement.difference) return;
    if (typeof navigator.share === "function") {
      try {
        const files = image ? [image.file] : undefined;
        await navigator.share({
          title, text: caption.slice(0, -(recapHome.length + 1)), url: recapHome,
          ...(files && navigator.canShare?.({ files }) ? { files } : {}),
        });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(caption);
      setMessage("Recap copied. Paste it into your group chat.");
    } catch {
      setShowText(true);
      setMessage("Select and copy the recap below.");
    }
  };
  return (
    <Modal title={title} eyebrow="The session journal" onClose={onClose}>
      <article className="recap-preview" aria-label="River night settlement card">
        <div className="recap-brand"><strong>♠ river.</strong><span className="eyebrow">Night settlement</span></div>
        <h3>{recap.title}</h3>
        <p className="recap-date">{recap.date} · {recap.stakes}</p>
        <SettlementSummary settlement={settlement} currency={session.currency} />
        <div className="recap-key settlement-top-hand">
          <div>
            <p className="eyebrow">Top hand · biggest linked pot</p>
            <p>{topHandLine}</p>
          </div>
          {recap.keyHand && <div className="saved-cards">
            {recap.keyHand.table.hero.map((card, i) => <PlayingCard key={i} card={card} small />)}
          </div>}
        </div>
        <a className="recap-home" href={recapHome} target="_blank" rel="noreferrer">{recapHome}</a>
      </article>
      {!settlement.difference && <div className="recap-actions">
        <button className="primary-button" onClick={() => void share()}><Share2 size={16} /> Share recap</button>
        {image && <a className="secondary-button" href={image.url} download={filename}><Download size={16} /> Download PNG</a>}
      </div>}
      <p className="recap-status" role="status">{message}</p>
      {showText && <textarea className="settlement-copy" aria-label="Recap text" readOnly
        value={caption} onFocus={(event) => event.currentTarget.select()} />}
    </Modal>
  );
}
