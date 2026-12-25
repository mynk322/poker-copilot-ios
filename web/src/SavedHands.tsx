import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  Clock3,
  Plus,
  Play,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { Modal, PlayingCard } from "./components";
import { BankrollTrend } from "./BankrollTrend";
import { HandReplayer } from "./HandReplayer";
import { SessionRecapDialog } from "./SessionRecap";
import {
  SettlementEditor, SettlementRecapDialog, SettlementSummary, parseSettlementPlayers,
} from "./SessionSettlement";
import type { SettlementPlayerDraft } from "./SessionSettlement";
import { PostSessionLeaks, usePostSessionLeaks } from "./PostSessionLeaks";
import type { LeakTarget } from "./leak-finder";
import { ShareSpot } from "./SpotTrainer";
import { savedPackURL, shareablePackHands } from "./pack";
import { WhatIfExplorer } from "./WhatIfExplorer";
import {
  BOARD_COUNT,
  REVIEW_ACTIONS,
  STREETS,
  SYMBOLS,
  localId,
  money,
  position,
} from "./types";
import type { PokerSession, ReviewAction, SavedHand } from "./types";
import { handName } from "./evaluator";
import { visibleHandCards } from "./table-street";
import {
  CURRENCIES,
  POSITIONS,
  actionSummary,
  actionTitle,
  availableTags,
  bbFormat,
  breakdown,
  currencyTotals,
  emptyFilter,
  journalMoney,
  linkedHands,
  matchesHand,
  normalizeTags,
  parseMoney,
  sessionBBPerHour,
  sessionDuration,
  sessionNet,
  sessionPresetDraft,
  startingHandType,
  studyFocus,
  tagKey,
} from "./journal";
import type { Dimension } from "./journal";
import { readPresets } from "./presets";
import { sessionSettlement, validSettlementPlayers } from "./session-settlement";
import { validSession } from "./storage";
import { SavedHandsLeakDrillBanner } from "./LeakDrills";
import type { LeakDrillProgressMap } from "./leak-drills";
import "./journal.css";

type HandPatch = Pick<SavedHand, "tags" | "actualAction" | "actualAmount">;
type JournalSheet =
  | { type: "pack" }
  | { type: "hand"; id: string }
  | { type: "session"; id?: string }
  | { type: "recap"; id: string }
  | { type: "settlement"; id: string }
  | { type: "delete"; id: string };
const rate = (part: number, total: number) =>
  total ? `${Math.round((part / total) * 100)}%` : "—";
const sessionDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function HandCards({ hand }: { hand: SavedHand }) {
  return (
    <div className="saved-cards">
      {hand.table.hero.map((card, i) => (
        <PlayingCard card={card} small key={`hero-${i}`} />
      ))}
      {!!hand.table.street && <span className="saved-separator" />}
      {hand.table.board
        .slice(0, BOARD_COUNT[hand.table.street])
        .filter(Boolean)
        .map((card, i) => (
          <PlayingCard card={card} small key={`board-${i}`} />
        ))}
    </div>
  );
}

function PackBuilder({ hands, onClose }: { hands: SavedHand[]; onClose: () => void }) {
  const shareable = useMemo(() => shareablePackHands(hands), [hands]);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [fallback, setFallback] = useState("");
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  const chosen = selected.flatMap(id => shareable.filter(hand => hand.id === id));
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Pack link copied. Send it to a friend!");
    } catch {
      setFallback(url);
      setStatus("Select and copy your pack link below.");
    } finally {
      setBusy(false);
    }
  };
  const begin = () => {
    setBusy(true);
    setStatus("");
    setFallback("");
  };
  const fail = (message: string) => {
    setStatus(message);
    setBusy(false);
  };
  const topThree = () => {
    begin();
    setStatus("Finding your toughest spots…");
    try {
      const task = new Worker(new URL("./pack.worker.ts", import.meta.url), { type: "module" });
      worker.current = task;
      const finish = () => { task.terminate(); worker.current = null; };
      task.onmessage = ({ data }: MessageEvent<{ url: string } | { error: string }>) => {
        finish();
        if ("url" in data) void copy(data.url);
        else fail(data.error);
      };
      task.onerror = () => {
        finish();
        fail("Could not rank your hands. Try again or pick three manually.");
      };
      task.postMessage({ hands: shareable });
    } catch {
      worker.current?.terminate();
      worker.current = null;
      fail("Could not rank your hands. Try again or pick three manually.");
    }
  };
  const copyPicked = () => {
    begin();
    try { void copy(savedPackURL(chosen)); }
    catch (error) { fail(error instanceof Error ? error.message : "Could not build your pack."); }
  };
  return (
    <Modal title="Beat My Pack" eyebrow="THREE-HAND FRIEND CHALLENGE" onClose={onClose}>
      <div className="pack-builder">
        <p className="muted">Send a friend three decisions. They’ll play first, then compare their choices with yours and River’s.</p>
        {shareable.length < 3 ? (
          <p className="pack-builder-empty">Save at least 3 shareable hands to build a pack. You have {shareable.length} / 3.</p>
        ) : (
          <>
            <div className="pack-builder-actions">
              <button className="primary-button" disabled={busy} onClick={topThree}><Share2 size={16} /> Top 3 Toughest Spots</button>
              <button className="secondary-button" aria-expanded={picking} aria-controls="pack-hand-picker" disabled={busy} onClick={() => setPicking(!picking)}>Pick 3 Hands</button>
            </div>
            <div id="pack-hand-picker" hidden={!picking}>
              <fieldset className="pack-hand-picker" disabled={busy}>
                <legend>Choose the hands in the order you want them played.</legend>
                <div className="pack-hand-list">
                  {shareable.map(hand => {
                    const checked = selected.includes(hand.id);
                    return <label key={hand.id}>
                      <input type="checkbox" checked={checked} disabled={!checked && chosen.length === 3}
                        onChange={() => {
                          setSelected(checked ? selected.filter(id => id !== hand.id) : [...chosen.map(hand => hand.id), hand.id]);
                          setFallback("");
                          setStatus("");
                        }} />
                      <span>{STREETS[hand.table.street]} · {sessionDate(hand.date)}</span>
                      <span className="pack-hand-cards">
                        {hand.table.hero.map(card => card && `${card[0]}${SYMBOLS[card[1]]}`).join(" ")}
                        {hand.table.street > 0 && " · " + hand.table.board.slice(0, BOARD_COUNT[hand.table.street])
                          .map(card => card && `${card[0]}${SYMBOLS[card[1]]}`).join(" ")}
                      </span>
                    </label>;
                  })}
                </div>
                <div className="pack-builder-actions">
                  <span aria-live="polite">{chosen.length} / 3 selected</span>
                  <button className="primary-button" disabled={chosen.length !== 3} onClick={copyPicked}>Copy Pack Link</button>
                </div>
              </fieldset>
            </div>
          </>
        )}
        {status && <p className="help-text" role="status">{status}</p>}
        {fallback && <label className="field"><span>Pack link</span><input readOnly value={fallback} onFocus={event => event.target.select()} /></label>}
      </div>
    </Modal>
  );
}

function Comparison({ hand }: { hand: SavedHand }) {
  const comparable = !!hand.advice && !!hand.actualAction;
  return (
    <div className="hand-comparison">
      <div>
        <span>River’s saved advice</span>
        <strong>
          {hand.advice
            ? actionTitle(
                hand.advice.action,
                hand.advice.amount,
                hand.table.currency,
              )
            : "No saved advice"}
        </strong>
      </div>
      <div>
        <span>Your actual play</span>
        <strong>
          {actionTitle(
            hand.actualAction,
            hand.actualAmount,
            hand.table.currency,
          )}
        </strong>
      </div>
      {comparable && (
        <p
          className={
            hand.advice!.action === hand.actualAction
              ? "match-label"
              : "difference-label"
          }
        >
          {hand.advice!.action === hand.actualAction
            ? "Action matches advice"
            : "Action differs · study this spot"}
        </p>
      )}
    </div>
  );
}
function Focus({
  hands,
  onOpenDrills,
}: {
  hands: SavedHand[];
  onOpenDrills: () => void;
}) {
  const focus = studyFocus(hands);
  return (
    <aside className="study-focus">
      <p className="eyebrow">Top study focus</p>
      <h3>{focus.title}</h3>
      <p>{focus.detail}</p>
      <small>
        {focus.reviewed} reviewed · {focus.different} action differences. A
        study prompt, not a proven mistake or lost profit.
      </small>
      <button
        type="button"
        className="text-button"
        style={{ marginTop: "10px", paddingLeft: 0 }}
        onClick={onOpenDrills}
      >
        Practice leak drills <ArrowUpRight size={14} />
      </button>
    </aside>
  );
}
function Performance({
  hands,
  allHands,
  sessions,
  filtered,
  leakProgress,
  onOpenDrills,
}: {
  hands: SavedHand[];
  allHands: SavedHand[];
  sessions: PokerSession[];
  filtered: boolean;
  leakProgress: LeakDrillProgressMap;
  onOpenDrills: () => void;
}) {
  const [dimension, setDimension] = useState<Dimension>("Position");
  const summary = actionSummary(hands);
  const totals = currencyTotals(sessions);
  return (
    <section
      className="performance-card"
      aria-label="Performance and leak breakdown"
    >
      <div className="journal-section-heading">
        <div>
          <p className="eyebrow">Your game, in perspective</p>
          <h2>Performance &amp; leak breakdown</h2>
        </div>
        <TrendingUp size={23} strokeWidth={1.4} />
      </div>
      <SavedHandsLeakDrillBanner
        hands={allHands}
        progress={leakProgress}
        onOpen={onOpenDrills}
      />
      <div className="performance-totals">
        <div>
          <span>All session P&amp;L · unfiltered</span>
          {totals.length ? (
            totals.map((t) => (
              <strong
                key={t.currency}
                className={t.net < 0 ? "negative" : "positive"}
              >
                {journalMoney(t.currency, t.net, true)}{" "}
                <small>
                  {t.currency} · {t.count}{" "}
                  {t.count === 1 ? "session" : "sessions"}
                </small>
              </strong>
            ))
          ) : (
            <strong className="muted">No sessions yet</strong>
          )}
        </div>
        <div>
          <span>{filtered ? "Filtered" : "Saved"} hands</span>
          <strong>{summary.total}</strong>
          <small>{summary.reviewed} with advice + actual play</small>
        </div>
        <div>
          <span>Advice match</span>
          <strong>{rate(summary.matched, summary.reviewed)}</strong>
          <small>
            {summary.matched} of {summary.reviewed} reviewed
          </small>
        </div>
      </div>
      <details className="leak-details">
        <summary>Explore action differences</summary>
        <div
          className="journal-segments"
          role="group"
          aria-label="Breakdown dimension"
        >
          {(["Position", "Street", "Hand type"] as Dimension[]).map((d) => (
            <button
              key={d}
              aria-pressed={d === dimension}
              onClick={() => setDimension(d)}
            >
              {d}
            </button>
          ))}
        </div>
        <div
          className="breakdown-scroll"
          role="region"
          aria-label={`${dimension} action breakdown`}
          tabIndex={0}
        >
          <table className="breakdown-table">
            <thead>
              <tr>
                <th scope="col">{dimension}</th>
                <th scope="col">Hands</th>
                <th scope="col">Reviewed</th>
                <th scope="col">Match</th>
                <th scope="col">Different</th>
              </tr>
            </thead>
            <tbody>
              {breakdown(hands, dimension).map((row) => (
                <tr key={row.title}>
                  <th scope="row">{row.title}</th>
                  <td>{row.total}</td>
                  <td>{row.reviewed}</td>
                  <td>{rate(row.matched, row.reviewed)}</td>
                  <td>{rate(row.different, row.reviewed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!hands.length && <p className="muted">No hands in this selection.</p>}
        <p className="journal-help">
          Hand counts and rates follow your search and filters. Only hands with
          both saved advice and actual play enter rates; — means no reviews.
          Actions only, not sizing. Session P&amp;L is never attributed to a
          position or hand type.
        </p>
      </details>
    </section>
  );
}
function HandEditor({
  hand,
  tags: available,
  onClose,
  onSave,
}: {
  hand: SavedHand;
  tags: string[];
  onClose: () => void;
  onSave: (patch: HandPatch) => boolean;
}) {
  const [tags, setTags] = useState(hand.tags);
  const [custom, setCustom] = useState("");
  const [action, setAction] = useState<ReviewAction | "">(
    hand.actualAction || "",
  );
  const [amount, setAmount] = useState(
    hand.actualAmount === undefined ? "" : String(hand.actualAmount),
  );
  const [error, setError] = useState("");
  const hasAmount = !!action && !["Fold", "Check"].includes(action);
  const addTag = () => {
    if (custom.trim()) {
      setTags(normalizeTags([...tags, custom]));
      setCustom("");
    }
  };
  return (
    <Modal
      title="Review saved hand"
      eyebrow={`${position(hand.table)} · ${STREETS[hand.table.street]}`}
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const cents =
            hasAmount && amount.trim() ? parseMoney(amount) : undefined;
          if (hasAmount && amount.trim() && cents === undefined) {
            setError(
              "Enter an amount from 0 to 1,000,000,000, with up to two decimal places.",
            );
            return;
          }
          if (
            onSave({
              tags: normalizeTags([
                ...tags,
                ...(custom.trim() ? [custom] : []),
              ]),
              actualAction: action || undefined,
              actualAmount: cents === undefined ? undefined : cents / 100,
            })
          )
            onClose();
          else
            setError(
              "Could not save in this browser. Free up storage or allow site storage, then try again.",
            );
        }}
      >
        <HandCards hand={hand} />
        <section className="tag-editor" aria-label="Hand tags">
          <h3>Find it again with tags</h3>
          <p className="journal-help">
            Quick tags or your own label, up to 32 characters.
          </p>
          <div className="tag-options">
            {normalizeTags([...available, ...tags]).map((tag) => (
              <button
                type="button"
                className="tag-pill"
                key={tag}
                aria-pressed={tags.some((t) => tagKey(t) === tagKey(tag))}
                onClick={() =>
                  setTags(
                    tags.some((t) => tagKey(t) === tagKey(tag))
                      ? tags.filter((t) => tagKey(t) !== tagKey(tag))
                      : normalizeTags([...tags, tag]),
                  )
                }
              >
                {tags.some((t) => tagKey(t) === tagKey(tag)) && (
                  <Check size={12} />
                )}
                {tag}
              </button>
            ))}
          </div>
          <div className="custom-tag">
            <label className="field">
              <span>Custom tag</span>
              <input
                maxLength={64}
                value={custom}
                placeholder="e.g. Thin value"
                onChange={(e) =>
                  setCustom([...e.target.value].slice(0, 32).join(""))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTag();
                  }
                }}
              />
            </label>
            <button
              className="secondary-button"
              type="button"
              disabled={!custom.trim()}
              onClick={addTag}
            >
              Add tag
            </button>
          </div>
        </section>
        <section className="play-editor">
          <h3>Record your actual play</h3>
          <Comparison hand={hand} />
          {hand.advice ? (
            <p className="journal-help">{hand.advice.reason}</p>
          ) : (
            <p className="journal-help">
              This hand has no saved advice. New hands saved after a confirmed
              table review include River’s suggestion. Nothing is inferred for
              older hands.
            </p>
          )}
          <div className="form-grid">
            <label className="field">
              <span>Actual action</span>
              <select
                value={action}
                onChange={(e) => {
                  setAction(e.target.value as ReviewAction | "");
                  setAmount("");
                }}
              >
                <option value="">Not recorded</option>
                {REVIEW_ACTIONS.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            {hasAmount && (
              <label className="field">
                <span>
                  {action === "Raise" ? "Raise-to total" : "Amount"} (
                  {hand.table.currency}, optional)
                </span>
                <input
                  inputMode="decimal"
                  value={amount}
                  placeholder="0.00"
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            )}
          </div>
          <p className="journal-help">
            Record what you did, not the outcome. Matches compare actions, not
            amounts. River is a heuristic study tool, not a solver.
          </p>
        </section>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-button" type="submit">
            Save review <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}
function SessionEditor({
  session,
  hands,
  currency,
  onClose,
  onSave,
}: {
  session?: PokerSession;
  hands: SavedHand[];
  currency: string;
  onClose: () => void;
  onSave: (s: PokerSession) => boolean;
}) {
  const [draft, setDraft] = useState<PokerSession>(() =>
    session
      ? { ...session, handIDs: linkedHands(session, hands).map((h) => h.id) }
      : {
          id: localId(),
          date: today(),
          name: "",
          stakes: "1 / 2 NLH",
          currency,
          buyInCents: 20000,
          cashOutCents: 20000,
          handIDs: [],
        },
  );
  const [buyIn, setBuyIn] = useState(String(draft.buyInCents / 100));
  const [rebuys, setRebuys] = useState(draft.rebuysCents ? String(draft.rebuysCents / 100) : "");
  const [cashOut, setCashOut] = useState(String(draft.cashOutCents / 100));
  const [settlementPlayers, setSettlementPlayers] = useState<SettlementPlayerDraft[]>(() =>
    (draft.settlementPlayers ?? []).map((player) => ({
      id: player.id, name: player.name, buyIn: String(player.buyInCents / 100),
      rebuys: player.rebuysCents ? String(player.rebuysCents / 100) : "",
      cashOut: String(player.cashOutCents / 100),
    })),
  );
  const cashEdited = useRef(false);
  const [duration, setDuration] = useState(draft.durationMinutes?.toString() ?? "");
  const [handsPlayedText, setHandsPlayed] = useState(draft.handsPlayed?.toString() ?? "");
  const [bigBlind, setBigBlind] = useState(draft.bigBlindCents === undefined ? "" : String(draft.bigBlindCents / 100));
  const [error, setError] = useState("");
  const [presets] = useState(readPresets);
  const presetExists = presets.some((p) => p.id === draft.presetId);
  const buy = parseMoney(buyIn),
    rebuy = rebuys.trim() ? parseMoney(rebuys) : 0,
    cash = parseMoney(cashOut);
  const invested = buy === undefined || rebuy === undefined ? undefined : buy + rebuy;
  const net = cash === undefined || invested === undefined ? undefined : cash - invested;
  const hostName = (draft.settlementHostName ?? "").trim();
  const parsedPlayers = parseSettlementPlayers(settlementPlayers);
  const settlement = settlementPlayers.length && parsedPlayers && buy !== undefined && buy > 0 &&
    rebuy !== undefined && cash !== undefined
    ? sessionSettlement({
        buyInCents: buy, rebuysCents: rebuy, cashOutCents: cash,
        settlementHostName: hostName, settlementPlayers: parsedPlayers,
      })
    : undefined;
  const nextRebuy = buy && rebuy !== undefined ? String((buy + rebuy) / 100) : "";
  const eligible = hands.filter((h) => h.table.currency === draft.currency);
  const selectPreset = (id: string) => {
    const preset = presets.find((p) => p.id === id);
    if (!preset) {
      setDraft({ ...draft, presetId: undefined, presetName: undefined });
      return;
    }
    const next = sessionPresetDraft(draft, preset, { editing: !!session, buy, cash, cashEdited: cashEdited.current });
    setDraft(next.draft);
    if (next.buyIn !== undefined) setBuyIn(next.buyIn);
    if (next.cashOut !== undefined) setCashOut(next.cashOut);
    if (next.bigBlind !== undefined) setBigBlind(next.bigBlind);
  };
  return (
    <Modal
      title={session ? "Edit session" : "Log a session"}
      eyebrow="The session journal"
      onClose={onClose}
      wide
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const durationMinutes = duration.trim() === "" ? undefined : Number(duration);
          if (durationMinutes !== undefined &&
            (!/^\d+$/.test(duration.trim()) || !Number.isSafeInteger(durationMinutes) || durationMinutes <= 0)) {
            setError("Enter a positive whole number of minutes, or leave duration blank.");
            return;
          }
          const handsPlayed = handsPlayedText.trim() === "" ? undefined : Number(handsPlayedText);
          if (handsPlayed !== undefined &&
            (!/^\d+$/.test(handsPlayedText.trim()) || !Number.isSafeInteger(handsPlayed) || handsPlayed <= 0)) {
            setError("Enter a positive whole number of hands played, or leave it blank.");
            return;
          }
          const bigBlindCents = parseMoney(bigBlind);
          if (bigBlind.trim() && !bigBlindCents) {
            setError("Enter a positive big blind with up to two decimal places, or leave it blank.");
            return;
          }
          if (rebuy === undefined) {
            setError("Enter nonnegative rebuys with up to two decimal places and a maximum of 1,000,000,000, or leave it blank.");
            return;
          }
          if (settlementPlayers.length && (!parsedPlayers || !validSettlementPlayers(parsedPlayers, hostName))) {
            setError("Enter a unique name for everyone, a positive buy-in, and nonnegative rebuys and cash-out. Use up to two decimal places.");
            return;
          }
          const next = {
            ...draft,
            name: draft.name.trim(),
            stakes: draft.stakes.trim(),
            buyInCents: buy ?? -1,
            rebuysCents: rebuy || undefined,
            cashOutCents: cash ?? -1,
            settlementHostName: settlementPlayers.length ? hostName : undefined,
            settlementPlayers: settlementPlayers.length ? parsedPlayers : undefined,
            durationMinutes,
            handsPlayed,
            bigBlindCents,
            handIDs: eligible
              .filter((h) => draft.handIDs.includes(h.id))
              .map((h) => h.id),
          };
          if (!validSession(next)) {
            setError(
              "Add a valid date, stakes, a positive buy-in and a nonnegative cash-out. Amounts allow up to two decimal places and a maximum of 1,000,000,000.",
            );
            return;
          }
          if (onSave(next)) onClose();
          else
            setError(
              "Could not save in this browser. Allow site storage or free up space, then try again.",
            );
        }}
      >
        <div className="form-grid journal-form">
          <label className="field session-preset-field">
            <span>Home-game table preset</span>
            <select value={draft.presetId ?? ""} onChange={(e) => selectPreset(e.target.value)}>
              <option value="">No preset</option>
              {draft.presetId && !presetExists && (
                <option value={draft.presetId}>{draft.presetName || "Saved preset"} (no longer available)</option>
              )}
              {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Session name (optional)</span>
            <input
              value={draft.name}
              maxLength={80}
              placeholder="Friday night"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Date</span>
            <input
              type="date"
              required
              value={draft.date}
              onChange={(e) => setDraft({ ...draft, date: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Stakes</span>
            <input
              required
              maxLength={80}
              value={draft.stakes}
              onChange={(e) => setDraft({ ...draft, stakes: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Currency</span>
            <select
              value={draft.currency}
              onChange={(e) =>
                setDraft({ ...draft, currency: e.target.value, handIDs: [] })
              }
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Your buy-in ({draft.currency})</span>
            <input
              required
              inputMode="decimal"
              value={buyIn}
              onChange={(e) => setBuyIn(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Your cash-out ({draft.currency})</span>
            <input
              required
              inputMode="decimal"
              value={cashOut}
              onChange={(e) => {
                cashEdited.current = true;
                setCashOut(e.target.value);
              }}
            />
            <small>Zero is a valid result.</small>
          </label>
          <div className="session-rebuys">
            <label className="field">
              <span>Your rebuys ({draft.currency}, optional)</span>
              <input inputMode="decimal" value={rebuys} placeholder="0" onChange={(e) => setRebuys(e.target.value)} />
            </label>
            <button type="button" className="secondary-button" disabled={parseMoney(nextRebuy) === undefined}
              onClick={() => setRebuys(nextRebuy)}>+1 buy-in</button>
          </div>
          <label className="field">
            <span>Duration in minutes (optional)</span>
            <input inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} />
          </label>
          <label className="field">
            <span>Hands played (optional)</span>
            <input inputMode="numeric" value={handsPlayedText} onChange={(e) => setHandsPlayed(e.target.value)} />
            <small>All hands played, not just hands saved.</small>
          </label>
          <label className="field">
            <span>Big blind ({draft.currency}, optional)</span>
            <input inputMode="decimal" value={bigBlind} onChange={(e) => setBigBlind(e.target.value)} />
            <small>Enter for sessions played at one blind level.</small>
          </label>
        </div>
        <div className="session-net-preview">
          <div>
            <span>Net P&amp;L</span>
            {rebuy !== undefined && rebuy > 0 && invested !== undefined && (
              <small>Total invested: {journalMoney(draft.currency, invested)}</small>
            )}
          </div>
          <strong className={net !== undefined && net < 0 ? "negative" : "positive"}>
            {net === undefined ? "—" : journalMoney(draft.currency, net, true)}
          </strong>
        </div>
        <SettlementEditor
          host={draft.settlementHostName ?? ""}
          onHost={(name) => setDraft({ ...draft, settlementHostName: name })}
          players={settlementPlayers}
          onPlayers={setSettlementPlayers}
          currency={draft.currency}
          settlement={settlement}
        />
        <fieldset className="hand-link-picker">
          <legend>Link saved hands · {draft.handIDs.length} selected</legend>
          <p className="journal-help">
            Only {draft.currency} hands can be linked. Changing currency clears
            the selection.
          </p>
          {eligible.length ? (
            eligible.map((h) => (
              <label className="link-hand-option" key={h.id}>
                <input
                  type="checkbox"
                  checked={draft.handIDs.includes(h.id)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      handIDs: e.target.checked
                        ? [...draft.handIDs, h.id]
                        : draft.handIDs.filter((id) => id !== h.id),
                    })
                  }
                />
                <span>
                  <strong>
                    {h.table.hero.filter(Boolean).join(" ")} ·{" "}
                    {position(h.table)} · {STREETS[h.table.street]}
                  </strong>
                  <small>
                    {new Date(h.date).toLocaleString()} ·{" "}
                    {h.tags.join(", ") || startingHandType(h)}
                  </small>
                </span>
              </label>
            ))
          ) : (
            <p className="muted">
              No saved hands in {draft.currency} yet. You can link hands later.
            </p>
          )}
        </fieldset>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-button" type="submit">
            Save session <Check size={16} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function SavedHands({
  hands,
  sessions,
  currency,
  leakProgress,
  leakStudyDays,
  onOpenDrills,
  onDrillLeak,
  onRestore,
  onDelete,
  onNote,
  onReview,
  onSession,
  onDeleteSession,
  goTable,
  initialOpenPack = false,
}: {
  hands: SavedHand[];
  sessions: PokerSession[];
  currency: string;
  leakProgress: LeakDrillProgressMap;
  leakStudyDays: Set<string>;
  onOpenDrills: () => void;
  onDrillLeak: (target: LeakTarget) => void;
  onRestore: (h: SavedHand) => void;
  onDelete: (id: string) => void;
  onNote: (id: string, note: string) => void;
  onReview: (id: string, patch: HandPatch) => boolean;
  onSession: (s: PokerSession) => boolean;
  onDeleteSession: (id: string) => boolean;
  goTable: () => void;
  initialOpenPack?: boolean;
}) {
  const [section, setSection] = useState<"hands" | "sessions">("hands");
  const leakReport = usePostSessionLeaks(hands);
  const [filter, setFilter] = useState(emptyFilter);
  const [showFilters, setShowFilters] = useState(false);
  const [sheet, setSheet] = useState<JournalSheet | null>(
    () => history.state?.riverJournal || null,
  );
  const [deleteError, setDeleteError] = useState("");
  const [exploring, setExploring] = useState<string | null>(null);
  const [replaying, setReplaying] = useState<string | null>(null);
  // Journal dialogs participate in Back/Forward just like the table editors.
  const openSheet = useCallback((next: JournalSheet) => {
    history.pushState({ riverJournal: next }, "");
    setSheet(next);
    setDeleteError("");
  }, []);
  const closeSheet = () => {
    if (history.state?.riverJournal) history.back();
    else setSheet(null);
  };
  useEffect(() => {
    const pop = () => setSheet(history.state?.riverJournal || null);
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
    };
  }, []);
  useEffect(() => {
    if (initialOpenPack && !history.state?.riverJournal) openSheet({ type: "pack" });
  }, [initialOpenPack, openSheet]);
  const tags = availableTags(hands);
  const filtered = hands.filter((h) => matchesHand(h, filter));
  const filterCount = [filter.tag, filter.position, filter.street].filter(
    Boolean,
  ).length;
  const active = !!filter.query.trim() || filterCount > 0;
  const editingHand =
    sheet?.type === "hand" ? hands.find((h) => h.id === sheet.id) : undefined;
  // History keeps identity only: Forward must never resurrect stale journal values.
  const selectedSession =
    sheet && sheet.type !== "hand" && sheet.type !== "pack" && sheet.id
      ? sessions.find((s) => s.id === sheet.id)
      : undefined;
  const latestSession = sessions.reduce<PokerSession | undefined>(
    (latest, session) => !latest || session.date > latest.date ? session : latest, undefined,
  );
  return (
    <div className="journal-page">
      <div className="page-title">
        <div>
          <p className="eyebrow">Good decisions are worth revisiting.</p>
          <h1>
            Saved hands<span>.</span>
          </h1>
          <p className="page-subtitle">Keep the hand. Find the lesson.</p>
        </div>
        <button
          className="primary-button"
          onClick={() => openSheet({ type: "session" })}
        >
          <Plus size={16} /> Log session
        </button>
      </div>
      <div className="journal-toolbar">
        <div
          className="journal-segments"
          role="group"
          aria-label="Library view"
        >
          <button
            aria-pressed={section === "hands"}
            onClick={() => setSection("hands")}
          >
            Hands <span>{hands.length}</span>
          </button>
          <button
            aria-pressed={section === "sessions"}
            onClick={() => setSection("sessions")}
          >
            Sessions <span>{sessions.length}</span>
          </button>
        </div>
        <span className="journal-help">
          {hands.length} / 100 hands · only on this browser
        </span>
      </div>
      <BankrollTrend hands={hands} sessions={sessions} currency={currency}
        drillDays={leakStudyDays} leakProgress={leakProgress} />
      <PostSessionLeaks report={leakReport} onDrill={onDrillLeak} />
      {section === "hands" && (
        <>
          {latestSession && (
            <button className="secondary-button" onClick={() => openSheet({ type: "recap", id: latestSession.id })}>
              <Share2 size={16} /> Share Result + Top Hand
            </button>
          )}
          <div className="pack-library-action">
            <div><strong>Three hands. One friendly challenge.</strong><p className="help-text">See if a friend can beat your plays.</p></div>
            <button className="secondary-button" onClick={() => openSheet({ type: "pack" })}><Share2 size={16} /> Beat My Pack</button>
          </div>
          <div className="library-search">
            <label className="search-field">
              <span className="sr-only">Search saved hands</span>
              <input
                value={filter.query}
                placeholder="Search tags, position, street, cards, notes…"
                onChange={(e) =>
                  setFilter({ ...filter, query: e.target.value })
                }
              />
              <span aria-live="polite">{filtered.length} hands</span>
            </label>
            <button
              className="secondary-button"
              aria-expanded={showFilters}
              aria-controls="hand-filters"
              onClick={() => setShowFilters(!showFilters)}
            >
              <SlidersHorizontal size={15} /> Filters
              {filterCount ? ` (${filterCount})` : ""}
            </button>
          </div>
          {showFilters && (
            <div className="hand-filters" id="hand-filters">
              <label className="field">
                <span>Tag</span>
                <select
                  value={filter.tag}
                  onChange={(e) =>
                    setFilter({ ...filter, tag: e.target.value })
                  }
                >
                  <option value="">All tags</option>
                  {normalizeTags([
                    ...tags,
                    ...(filter.tag ? [filter.tag] : []),
                  ]).map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Position</span>
                <select
                  value={filter.position}
                  onChange={(e) =>
                    setFilter({ ...filter, position: e.target.value })
                  }
                >
                  <option value="">All positions</option>
                  {POSITIONS.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Street</span>
                <select
                  value={filter.street}
                  onChange={(e) =>
                    setFilter({ ...filter, street: e.target.value })
                  }
                >
                  <option value="">All streets</option>
                  {STREETS.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {active && (
            <button
              className="clear-filters"
              onClick={() => setFilter(emptyFilter())}
            >
              <X size={13} /> Clear search &amp; filters
            </button>
          )}
        </>
      )}
      <Performance
        hands={section === "hands" ? filtered : hands}
        allHands={hands}
        sessions={sessions}
        filtered={section === "hands" && active}
        leakProgress={leakProgress}
        onOpenDrills={onOpenDrills}
      />
      {section === "hands" ? (
        !hands.length ? (
          <div className="empty-state">
            <Bookmark size={32} strokeWidth={1.3} />
            <h2>Your story starts at the table.</h2>
            <p>Save a hand to review your cards, tags, and decisions later.</p>
            <button className="primary-button" onClick={goTable}>
              Back to the table <ArrowRight size={16} />
            </button>
          </div>
        ) : (
          <>
            <div className="saved-grid">
              {filtered.map((h) => (
                <article className={`saved-hand ${exploring === h.id || replaying === h.id ? 'exploring' : ''}`} key={h.id}>
                  <div className="panel-top">
                    <span className="eyebrow">
                      {position(h.table)} · {replaying !== h.id && <>{STREETS[h.table.street]} · </>}
                      {h.table.currency}
                    </span>
                    <button
                      className="icon-button"
                      onClick={() => onDelete(h.id)}
                      aria-label={`Delete hand saved ${new Date(h.date).toLocaleString()}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {replaying !== h.id && <><HandCards hand={h} />
                  <h3>{handName(visibleHandCards(h.table))}</h3>
                  <p className="saved-meta">
                    <Clock3 size={12} /> {new Date(h.date).toLocaleString()} ·
                    Pot {money(h.table, h.table.pot)}
                  </p></>}
                  {replaying !== h.id && <ShareSpot table={h.table} hand={h} linkOnly />}
                  <button
                    className="secondary-button replay-toggle"
                    aria-expanded={replaying === h.id}
                    aria-controls={`replay-${h.id}`}
                    onClick={() => {
                      setExploring(null);
                      setReplaying(replaying === h.id ? null : h.id);
                    }}
                  >
                    {replaying === h.id ? <X size={16} /> : <Play size={16} />}
                    {replaying === h.id ? 'Close replayer' : 'Replay this hand'}
                  </button>
                  <div id={`replay-${h.id}`} hidden={replaying !== h.id}>
                    {replaying === h.id && <HandReplayer hand={h} />}
                  </div>
                  {replaying !== h.id && <>
                  <div className="hand-tags">
                    {h.tags.map((t) => (
                      <span className="tag-pill" key={t}>
                        {t}
                      </span>
                    ))}
                  </div>
                  <Comparison hand={h} />
                  <label className="sr-only" htmlFor={`note-${h.id}`}>
                    Study note
                  </label>
                  <textarea
                    id={`note-${h.id}`}
                    maxLength={400}
                    placeholder="What did you learn from this hand?"
                    value={h.note}
                    onChange={(e) => onNote(h.id, e.target.value)}
                  />
                  <button
                    className="secondary-button hand-review-button"
                    onClick={() => openSheet({ type: "hand", id: h.id })}
                  >
                    <Tag size={14} /> Tags &amp; record play
                  </button>
                  <button
                    className="restore-button"
                    onClick={() => onRestore(h)}
                  >
                    Review at the table <ArrowUpRight size={16} />
                  </button>
                  <button
                    className="restore-button what-if-toggle"
                    aria-expanded={exploring === h.id}
                    aria-controls={`explore-${h.id}`}
                    onClick={() => {
                      setReplaying(null);
                      setExploring(exploring === h.id ? null : h.id);
                    }}
                  >
                    {exploring === h.id ? 'Close What if?' : 'What if? Explore this hand'} <SlidersHorizontal size={16} />
                  </button>
                  {exploring === h.id && <div id={`explore-${h.id}`}><WhatIfExplorer key={h.id} table={h.table} context="saved hand" /></div>}
                  </>}
                </article>
              ))}
            </div>
            {!filtered.length && (
              <div className="journal-no-results">
                <h3>No hands match this combination.</h3>
                <p>
                  Try fewer filters or search for cards like As Qs or Ace of
                  spades.
                </p>
                <button
                  className="secondary-button"
                  onClick={() => setFilter(emptyFilter())}
                >
                  Clear search &amp; filters
                </button>
              </div>
            )}
          </>
        )
      ) : (
        <>
          {!sessions.length && (
            <div className="empty-state">
              <TrendingUp size={32} strokeWidth={1.3} />
              <h2>More than a final number.</h2>
              <p>
                Log your buy-in, cash-out, and the hands worth learning from.
              </p>
              <button
                className="primary-button"
                onClick={() => openSheet({ type: "session" })}
              >
                Log your first session <Plus size={16} />
              </button>
            </div>
          )}
          <div className="session-grid">
            {[...sessions]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((s) => {
                const linked = linkedHands(s, hands),
                  net = sessionNet(s),
                  rebuys = s.rebuysCents ?? 0,
                  bbPerHour = sessionBBPerHour(s);
                return (
                  <article className="session-card" key={s.id}>
                    <div className="journal-section-heading">
                      <div>
                        <p className="eyebrow">
                          {sessionDate(s.date)} · {s.currency}
                        </p>
                        <h2>{s.name || "Cash game"}</h2>
                        <p className="session-stakes">{s.stakes}</p>
                        {s.presetName && <span className="session-preset-badge">{s.presetName}</span>}
                      </div>
                      <strong
                        className={`session-result ${net < 0 ? "negative" : "positive"}`}
                      >
                        {journalMoney(s.currency, net, true)}
                        <small>NET P&amp;L</small>
                      </strong>
                    </div>
                    <dl className="session-amounts">
                      <div>
                        <dt>Buy-in</dt>
                        <dd>{journalMoney(s.currency, s.buyInCents)}</dd>
                      </div>
                      {rebuys > 0 && <div><dt>Rebuys</dt><dd>{journalMoney(s.currency, rebuys)}</dd></div>}
                      <div>
                        <dt>Cash-out</dt>
                        <dd>{journalMoney(s.currency, s.cashOutCents)}</dd>
                      </div>
                      <div>
                        <dt>Linked hands</dt>
                        <dd>{linked.length}</dd>
                      </div>
                      {s.durationMinutes && <div><dt>Duration</dt><dd>{sessionDuration(s.durationMinutes)}</dd></div>}
                      {bbPerHour !== undefined && <div><dt>BB/hr</dt><dd>{bbFormat.format(bbPerHour)} BB/hr</dd></div>}
                    </dl>
                    {!!s.settlementPlayers?.length && <details className="settlement-details">
                      <summary>Group settlement · {s.settlementPlayers.length + 1} players</summary>
                      <SettlementSummary settlement={sessionSettlement(s)} currency={s.currency} showPlayers />
                    </details>}
                    <Focus hands={linked} onOpenDrills={onOpenDrills} />
                    <details className="linked-hand-details">
                      <summary>
                        Linked hands &amp; advice comparison ({linked.length})
                      </summary>
                      {linked.length ? (
                        linked.map((h) => (
                          <div className="linked-hand-review" key={h.id}>
                            <p className="eyebrow">
                              {position(h.table)} · {STREETS[h.table.street]}
                            </p>
                            <HandCards hand={h} />
                            <Comparison hand={h} />
                            <button
                              className="secondary-button"
                              onClick={() =>
                                openSheet({ type: "hand", id: h.id })
                              }
                            >
                              Review hand &amp; record play{" "}
                              <ArrowUpRight size={14} />
                            </button>
                          </div>
                        ))
                      ) : (
                        <p className="muted">
                          Edit this session to link saved hands in {s.currency}.
                        </p>
                      )}
                    </details>
                    <div className="session-actions">
                      {!!s.settlementPlayers?.length && <button
                        className="primary-button"
                        onClick={() => openSheet({ type: "settlement", id: s.id })}
                      >
                        <Share2 size={16} /> Night Settlement + Top Hand Recap
                      </button>}
                      <button
                        className={s.settlementPlayers?.length ? "secondary-button" : "primary-button"}
                        onClick={() => openSheet({ type: "recap", id: s.id })}
                      >
                        <Share2 size={16} /> Share Result + Top Hand
                      </button>
                      <button
                        className="secondary-button"
                        onClick={() => openSheet({ type: "session", id: s.id })}
                      >
                        Edit session
                      </button>
                      <button
                        className="icon-button"
                        aria-label={`Delete session ${s.name || sessionDate(s.date)}`}
                        onClick={() => openSheet({ type: "delete", id: s.id })}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </article>
                );
              })}
          </div>
        </>
      )}
      <p className="local-footnote">
        <ShieldCheck size={14} /> Hands, tags, and sessions stay in this
        browser. Clearing site data removes your library and journal.
      </p>
      {sheet?.type === "pack" && <PackBuilder hands={hands} onClose={closeSheet} />}
      {editingHand && (
        <HandEditor
          key={editingHand.id}
          hand={editingHand}
          tags={tags}
          onClose={closeSheet}
          onSave={(patch) => onReview(editingHand.id, patch)}
        />
      )}
      {sheet?.type === "session" && (!sheet.id || selectedSession) && (
        <SessionEditor
          key={selectedSession?.id || "new"}
          session={selectedSession}
          hands={hands}
          currency={currency}
          onClose={closeSheet}
          onSave={(session) => {
            if (!onSession(session)) return false;
            // A saved new-session entry becomes an edit entry, not a duplicate draft.
            history.replaceState(
              { riverJournal: { type: "session", id: session.id } },
              "",
            );
            return true;
          }}
        />
      )}
      {sheet?.type === "recap" && selectedSession && (
        <SessionRecapDialog key={selectedSession.id} session={selectedSession} hands={hands}
          onClose={closeSheet} onDrill={onDrillLeak} leakProgress={leakProgress} />
      )}
      {sheet?.type === "settlement" && selectedSession?.settlementPlayers?.length ? (
        <SettlementRecapDialog key={selectedSession.id} session={selectedSession} hands={hands} onClose={closeSheet} />
      ) : null}
      {sheet?.type === "delete" && selectedSession && (
        <Modal title="Delete this session?" onClose={closeSheet}>
          <p className="muted">
            {selectedSession.name || "This session"} and its journal result will
            be removed. Your saved hands, tags, and recorded play stay in the
            library.
          </p>
          {deleteError && (
            <p className="error" role="alert">
              {deleteError}
            </p>
          )}
          <div className="modal-actions">
            <button className="secondary-button" onClick={closeSheet}>
              Keep session
            </button>
            <button
              className="primary-button"
              onClick={() => {
                if (onDeleteSession(selectedSession.id)) closeSheet();
                else
                  setDeleteError("Could not delete from storage. Try again.");
              }}
            >
              Delete session <Trash2 size={16} />
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
