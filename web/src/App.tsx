import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BookOpen,
  Check,
  CheckCheck,
  CircleHelp,
  Clock3,
  Copy,
  ExternalLink,
  Eye,
  Flag,
  Info,
  Layers3,
  LoaderCircle,
  Minus,
  Plus,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Spade,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  BOARD_COUNT,
  PREFLOP_ACTIONS,
  RANKS,
  STREET_ACTIONS,
  STREETS,
  STYLES,
  SUITS,
  SUIT_NAMES,
  SYMBOLS,
  cardName,
  localId,
  money,
  moveStreet,
  newPlayer,
  position,
  tableError,
} from "./types";
import type { Card, SavedHand, TableState } from "./types";
import { handName } from "./engine";
import type { Analysis } from "./engine";
import { normalizedTable } from "./betting";
import { persist, readHands, readTable } from "./storage";

type Page = "table" | "saved" | "learn";
type Sheet =
  | { type: "cards"; hero: boolean; index: number }
  | { type: "setup"; player?: number }
  | { type: "scan" }
  | { type: "new" }
  | { type: "method" }
  | null;
const percent = (n: number) => `${(n * 100).toFixed(1)}%`;
const clone = <T,>(v: T): T => structuredClone(v);

function PlayingCard({
  card,
  onClick,
  small,
  label,
  selected,
  disabled,
}: {
  card: Card | null;
  onClick?: () => void;
  small?: boolean;
  label?: string;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`playing-card ${card ? "" : "empty"} ${card && "hd".includes(card[1]) ? "red" : ""} ${small ? "small" : ""} ${selected ? "selected" : ""}`}
      aria-label={label || cardName(card)}
    >
      {card ? (
        <>
          <span className="card-corner">
            {card[0] === "T" ? "10" : card[0]}
            <span>{SYMBOLS[card[1]]}</span>
          </span>
          <span className="card-suit">{SYMBOLS[card[1]]}</span>
          <span className="card-bottom">
            {card[0] === "T" ? "10" : card[0]}
          </span>
        </>
      ) : (
        <Plus size={small ? 17 : 21} strokeWidth={1.2} />
      )}
    </button>
  );
}

function Modal({
  title,
  eyebrow,
  children,
  onClose,
  wide,
}: {
  title: string;
  eyebrow?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => {
      d.close();
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? "wide" : ""}`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-labelledby={titleId}
    >
      <div className="modal-inner">
        <header className="modal-head">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2 id={titleId}>{title}</h2>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={21} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

function CardEditor({
  table,
  initialHero,
  initialIndex,
  onApply,
  onClose,
}: {
  table: TableState;
  initialHero: boolean;
  initialIndex: number;
  onApply: (t: TableState) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => clone(table));
  const [target, setTarget] = useState({
    hero: initialHero,
    index: initialIndex,
  });
  const [suit, setSuit] = useState("s");
  const [error, setError] = useState("");
  const setCard = (card: Card | null) => {
    setError("");
    setDraft((current) => {
      let next = clone(current);
      if (!target.hero && card) next = moveStreet(next, Math.max(next.street, target.index < 3 ? 1 : target.index - 1));
      const group = target.hero ? next.hero : next.board;
      group[target.index] = card;
      return next;
    });
    if (card) {
      const group = target.hero ? draft.hero : draft.board;
      const count = target.hero
        ? 2
        : Math.max(
            BOARD_COUNT[draft.street],
            initialIndex < 3 ? 3 : initialIndex + 1,
          );
      const empty = Array.from({ length: count }, (_, i) => i).find(
        (i) => i !== target.index && !group[i],
      );
      if (empty !== undefined) setTarget({ ...target, index: empty });
    }
  };
  const currentCard = (target.hero ? draft.hero : draft.board)[target.index];
  const used = [...draft.hero, ...draft.board].filter(
    (c) => c && c !== currentCard,
  );
  return (
    <Modal
      title="Make it your hand."
      eyebrow="The full deck"
      onClose={onClose}
      wide
    >
      <p className="muted">
        Choose a slot, then a card. Every card can only be used once.
      </p>
      <div className="editor-groups">
        <div>
          <p className="eyebrow">Your cards</p>
          <div className="card-row">
            {draft.hero.map((card, i) => (
              <PlayingCard
                key={i}
                card={card}
                small
                selected={target.hero && target.index === i}
                label={`Edit hole card ${i + 1}: ${cardName(card)}`}
                onClick={() => setTarget({ hero: true, index: i })}
              />
            ))}
          </div>
        </div>
        <div>
          <p className="eyebrow">Community cards</p>
          <div className="card-row">
            {draft.board.map((card, i) => (
              <PlayingCard
                key={i}
                card={card}
                small
                selected={!target.hero && target.index === i}
                label={`Edit board card ${i + 1}: ${cardName(card)}`}
                onClick={() => setTarget({ hero: false, index: i })}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="suit-tabs" role="tablist" aria-label="Card suit">
        {SUITS.map((s) => (
          <button
            role="tab"
            aria-selected={suit === s}
            key={s}
            className={`${suit === s ? "active" : ""} ${"hd".includes(s) ? "red" : ""}`}
            onClick={() => setSuit(s)}
          >
            {SYMBOLS[s]} <span>{SUIT_NAMES[s]}</span>
          </button>
        ))}
      </div>
      <div className="deck-grid">
        {RANKS.map((rank) => {
          const c = rank + suit;
          return (
            <PlayingCard
              key={c}
              small
              card={c}
              disabled={used.includes(c)}
              label={`Select ${cardName(c)}${used.includes(c) ? ", already in use" : ""}`}
              onClick={() => setCard(c)}
            />
          );
        })}
      </div>
      <div className="editor-helper">
        <span>
          <span className="selection-dot" />{" "}
          {target.hero
            ? `Your card ${target.index + 1}`
            : `Board card ${target.index + 1}`}{" "}
          selected
        </span>
        <button
          className="text-button"
          onClick={() => setCard(null)}
          disabled={!currentCard}
        >
          Clear card
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button className="secondary-button" onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary-button"
          onClick={() => {
            if (
              draft.board.slice(0, BOARD_COUNT[draft.street]).some((c) => !c) &&
              draft.board.some(Boolean)
            ) {
              setError(
                "Fill every board slot for this street, or clear the board and start preflop.",
              );
              return;
            }
            if (!draft.board.some(Boolean)) draft.street = 0;
            onApply({ ...draft, example: false });
            onClose();
          }}
        >
          Apply cards <Check size={17} />
        </button>
      </div>
    </Modal>
  );
}

function Setup({
  table,
  player,
  onApply,
  onClose,
}: {
  table: TableState;
  player?: number;
  onApply: (t: TableState) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(() => clone(table));
  const [tab, setTab] = useState(player !== undefined ? "players" : "table");
  const [error, setError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  function amount(
    label: string,
    key:
      | "pot"
      | "toCall"
      | "stack"
      | "smallBlind"
      | "bigBlind"
      | "minRaise"
      | "committed",
    helper?: string,
  ) {
    return (
      <label className="field">
        <span>{label}</span>
        <div className="amount-input">
          <span>
            {{ USD: "$", EUR: "€", GBP: "£", INR: "₹" }[draft.currency]}
          </span>
          <input
            required
            type="number"
            inputMode="decimal"
            min={key === "bigBlind" ? "0.01" : "0"}
            max="1000000000"
            step="0.01"
            value={draft[key] ?? 0}
            onChange={(e) =>
              setDraft({
                ...draft,
                [key]: e.target.value === "" ? "" : Number(e.target.value),
              } as TableState)
            }
          />
        </div>
        {helper && <small>{helper}</small>}
      </label>
    );
  }
  return (
    <Modal
      title="Set your table."
      eyebrow="A little context. A clearer decision."
      onClose={onClose}
      wide
    >
      <div className="segmented modal-tabs">
        <button
          className={tab === "table" ? "active" : ""}
          onClick={() => setTab("table")}
        >
          Table & stakes
        </button>
        <button
          className={tab === "players" ? "active" : ""}
          onClick={() => setTab("players")}
        >
          Players & positions
        </button>
      </div>
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.smallBlind > draft.bigBlind) {
            setError("The small blind cannot exceed the big blind.");
            setTab("table");
            return;
          }
          onApply(normalizedTable({ ...draft, example: false }));
          onClose();
        }}
      >
        <div hidden={tab !== "table"}>
          <div className="form-grid">
            <label className="field">
              <span>Currency</span>
              <select
                value={draft.currency}
                onChange={(e) =>
                  setDraft({ ...draft, currency: e.target.value })
                }
              >
                {["USD", "EUR", "GBP", "INR"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Game</span>
              <div className="static-input">No-limit Texas Hold’em</div>
            </label>
            {amount("Small blind", "smallBlind")}
            {amount("Big blind", "bigBlind")}
            {amount(
              "Current pot",
              "pot",
              "Includes all bets already on the table.",
            )}
            {amount(
              "Amount to call",
              "toCall",
              "The extra amount you owe, not the total bet.",
            )}
            {amount("Your remaining stack", "stack")}
            {amount(
              "Minimum raise to",
              "minRaise",
              "Your total new contribution; check the live action.",
            )}
          </div>
          <div className="notice">
            <Info size={17} />
            <p>
              Single-pot cash-game study. Side pots, rake, tournament ICM, and
              full betting sequences aren’t modeled.
            </p>
          </div>
        </div>
        <div hidden={tab !== "players"}>
          <div className="player-count">
            <div>
              <strong>Seats at the table</strong>
              <p>Including you · 2–9 players</p>
            </div>
            <div className="stepper">
              <button
                type="button"
                aria-label="Remove one player"
                disabled={draft.players.length === 1}
                onClick={() =>
                  setDraft({
                    ...draft,
                    players: draft.players.slice(0, -1),
                    dealer: Math.min(draft.dealer, draft.players.length - 1),
                  })
                }
              >
                <Minus size={16} />
              </button>
              <span>{draft.players.length + 1}</span>
              <button
                type="button"
                aria-label="Add one player"
                disabled={draft.players.length === 8}
                onClick={() =>
                  setDraft({
                    ...draft,
                    players: [
                      ...draft.players,
                      newPlayer(draft.players.length + 1),
                    ],
                  })
                }
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
          <label className="field dealer-field">
            <span>Dealer button</span>
            <select
              value={draft.dealer}
              onChange={(e) =>
                setDraft({ ...draft, dealer: Number(e.target.value) })
              }
            >
              <option value={0}>You · dealer</option>
              {draft.players.map((p, i) => (
                <option key={p.id} value={i + 1}>
                  {p.name} · seat {i + 1}
                </option>
              ))}
            </select>
          </label>
          <div className="player-edit-list">
            {draft.players.map((p, i) => (
              <div
                className={`player-editor ${player === i ? "highlight" : ""}`}
                key={p.id}
              >
                <div className="seat-number">{i + 1}</div>
                <div className="player-fields">
                  <label className="sr-only" htmlFor={`name-${p.id}`}>
                    Seat {i + 1} name
                  </label>
                  <input
                    id={`name-${p.id}`}
                    aria-label={`Seat ${i + 1} name`}
                    required
                    maxLength={30}
                    value={p.name}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          j === i ? { ...x, name: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <label className="sr-only" htmlFor={`style-${p.id}`}>
                    Seat {i + 1} playing style
                  </label>
                  <select
                    id={`style-${p.id}`}
                    value={p.style}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          j === i
                            ? { ...x, style: e.target.value as typeof p.style }
                            : x,
                        ),
                      })
                    }
                  >
                    {STYLES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <label className="toggle-field">
                  <input
                    type="checkbox"
                    checked={p.active}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          j === i ? { ...x, active: e.target.checked } : x,
                        ),
                      })
                    }
                  />
                  <span className="toggle" />
                  <small>{p.active ? "In hand" : "Folded"}</small>
                </label>
              </div>
            ))}
          </div>
          <p className="help-text">
            Styles and actions estimate starting ranges, not known cards.
            “Unknown” uses an average player profile; unacted blinds stay wide.
          </p>
        </div>
        <details className="advanced-context">
          <summary>
            Betting context <span>For a more informed estimate</span>
          </summary>
          <div className="advanced-fields">
            {amount(
              "Your chips already committed this street",
              "committed",
              "Not included in your remaining stack.",
            )}
            <label className="check-field">
              <input
                type="checkbox"
                checked={draft.aggressor || false}
                onChange={(e) =>
                  setDraft({ ...draft, aggressor: e.target.checked })
                }
              />
              <span>You made the last preflop raise</span>
            </label>
            {draft.players.map((p, i) => (
              <div className="action-editor" key={p.id}>
                <strong>{p.name}</strong>
                <label className="field">
                  <span>Remaining stack · 0 means all-in</span>
                  <input type="number" min="0" max="1000000000" step="0.01" required value={p.stack}
                    onChange={e => setDraft({...draft, players: draft.players.map((x,j) => i === j ? {...x, stack: e.target.value === '' ? '' as unknown as number : Number(e.target.value)} : x)})} />
                </label>
                <label className="field">
                  <span>Committed this street</span>
                  <input type="number" min="0" max="1000000000" step="0.01" required value={p.committed ?? 0}
                    onChange={e => setDraft({...draft, players: draft.players.map((x,j) => i === j ? {...x, committed: e.target.value === '' ? '' as unknown as number : Number(e.target.value)} : x)})} />
                </label>
                <label className="field">
                  <span>Preflop action</span>
                  <select
                    value={p.preflop || "unknown"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                preflop: e.target.value as typeof p.preflop,
                              }
                            : x,
                        ),
                      })
                    }
                  >
                    {PREFLOP_ACTIONS.map((a) => (
                      <option value={a} key={a}>
                        {a === "threeBet"
                          ? "Re-raised (3-bet)"
                          : a === "unknown"
                            ? "Unknown"
                            : a[0].toUpperCase() + a.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>This street</span>
                  <select
                    value={p.action || "none"}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        players: draft.players.map((x, j) =>
                          i === j
                            ? {
                                ...x,
                                action: e.target.value as typeof p.action,
                              }
                            : x,
                        ),
                      })
                    }
                  >
                    {STREET_ACTIONS.map((a) => (
                      <option value={a} key={a}>
                        {a === "none"
                          ? "Unknown / not acted"
                          : a[0].toUpperCase() + a.slice(1)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ))}
          </div>
        </details>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              if (draft.players.some((p) => !p.name.trim())) {
                setError("Give each player a name.");
                setTab("players");
                return;
              }
              setTab("table");
              requestAnimationFrame(() => {
                if (formRef.current?.reportValidity())
                  formRef.current.requestSubmit();
              });
            }}
          >
            Save table <Check size={17} />
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PokerTable({
  table,
  onCards,
  onPlayer,
}: {
  table: TableState;
  onCards: (hero: boolean, i: number) => void;
  onPlayer: (i: number) => void;
}) {
  const n = table.players.length;
  return (
    <div className="table-scene">
      <div className="felt-shadow" />
      <div className="felt">
        <div className="felt-inner">
          <div className="felt-brand">
            <Spade size={15} fill="currentColor" />
            <span>RIVER</span>
          </div>
          <p className="table-stakes">
            {money(table, table.smallBlind)} / {money(table, table.bigBlind)}{" "}
            <span>·</span> NO-LIMIT HOLD’EM
          </p>
          <div className="board-cards">
            {table.board.map((card, i) => (
              <PlayingCard
                small
                key={i}
                card={i < BOARD_COUNT[table.street] ? card : null}
                label={`Board card ${i + 1}: ${cardName(card)}. Edit community cards`}
                onClick={() => onCards(false, i)}
              />
            ))}
          </div>
          <p className="board-hint">
            {table.street
              ? `${STREETS[table.street]} · tap cards to edit`
              : "Tap to add community cards"}
          </p>
          <div className="pot-on-table">
            <span className="chip-stack">
              <i />
              <i />
              <i />
            </span>
            <span>{money(table, table.pot)}</span>
          </div>
        </div>
      </div>
      {table.players.map((p, i) => {
        const angle =
          n === 1
            ? -Math.PI / 2
            : Math.PI * 0.88 + (i / (n - 1)) * Math.PI * 1.24;
        return (
          <button
            key={p.id}
            style={{
              left: `${50 + Math.cos(angle) * 43}%`,
              top: `${48 + Math.sin(angle) * 37}%`,
            }}
            className={`player-seat ${p.active ? "" : "folded"} ${n > 6 ? "many" : ""}`}
            onClick={() => onPlayer(i)}
            aria-label={`${p.name}, ${p.style}, ${p.active ? "in hand" : "folded"}. Edit player`}
          >
            <span className={`avatar avatar-${i % 4}`}>
              {p.name.slice(0, 1).toUpperCase()}
              {table.dealer === i + 1 && <span className="dealer">D</span>}
            </span>
            <strong>{p.name}</strong>
            <span className="player-style">
              {p.active ? p.style : "Folded"}
            </span>
          </button>
        );
      })}
      <div className="hero-seat">
        <span className="hero-dot" /> YOU{" "}
        <span className="hero-position">{position(table)}</span>
        {table.dealer === 0 && <span className="dealer inline">D</span>}
      </div>
    </div>
  );
}

function Advice({
  table,
  result,
  loading,
  error,
  onMethod,
}: {
  table: TableState;
  result: Analysis | null;
  loading: boolean;
  error: string;
  onMethod: () => void;
}) {
  const ready = !error && result && !loading;
  return (
    <aside className="advice-column">
      <section className="advice-panel">
        <div className="panel-eyebrow">
          <span>
            <Sparkles size={14} /> THE NEXT MOVE
          </span>
          <span className="live-dot" />
        </div>
        {!ready ? (
          <div className="advice-empty">
            {loading ? (
              <LoaderCircle className="spin" size={29} />
            ) : (
              <Layers3 size={29} />
            )}
            <h2>{loading ? "Reading the table…" : "Complete the picture."}</h2>
            <p>
              {loading
                ? "Estimating equity against your active opponents."
                : error || "Add your cards to discover your next move."}
            </p>
          </div>
        ) : (
          <>
            <div className="recommendation">
              <span className="action-label">SUGGESTED PLAY</span>
              <h2>
                {result.action}
                {result.amount > 0 && (
                  <span>{money(table, result.amount)}</span>
                )}
              </h2>
              {(result.action === "Raise" || result.action === "Bet") && (
                <p className="sizing-caption">
                  {result.action === "Raise"
                    ? "Total new contribution"
                    : "Suggested bet"}{" "}
                  ·{" "}
                  {result.amount >= table.stack
                    ? "all-in"
                    : `${(result.amount / table.bigBlind).toFixed(1)} BB`}
                </p>
              )}
              <p className="recommendation-reason">{result.reason}</p>
            </div>
            <div className="advice-divider" />
            <div className="equity-section">
              <div
                className="equity-ring"
                style={
                  {
                    "--equity": `${result.equity * 100}%`,
                  } as React.CSSProperties
                }
              >
                <div>
                  <strong>{percent(result.equity)}</strong>
                  <span>EQUITY</span>
                </div>
              </div>
              <div>
                <strong>Your share of the pot.</strong>
                <p>
                  Estimated against {result.opponents} active{" "}
                  {result.opponents === 1 ? "opponent" : "opponents"}, including
                  split pots.
                </p>
              </div>
            </div>
            <div className="odds-rows">
              <div>
                <span>
                  Price to call <CircleHelp size={13} />
                </span>
                <strong>{percent(result.required)}</strong>
              </div>
              <div>
                <span>
                  Call EV <span className="tiny-label">CHIP EST.</span>
                </span>
                <strong>
                  {result.callEV >= 0 ? "+" : "−"}
                  {money(table, Math.abs(result.callEV))}
                </strong>
              </div>
            </div>
          </>
        )}
        <button className="method-link" onClick={onMethod}>
          How River thinks <ArrowUpRight size={14} />
        </button>
      </section>
      <section className="read-panel">
        <div className="panel-top">
          <span className="eyebrow">READ THE TABLE</span>
          <Eye size={17} />
        </div>
        <h3>{ready ? result.hand : "Every detail matters."}</h3>
        <p>
          {ready
            ? result.texture
            : "Your cards, position, and the players around you all shape the decision."}
        </p>
        <div className="table-facts">
          <span>
            <Users size={13} />{" "}
            {table.players.filter((p) => p.active).length + 1} in the hand
          </span>
          <span>
            <Flag size={13} /> {position(table)}
          </span>
        </div>
      </section>
      <div className="private-note">
        <ShieldCheck size={17} />
        <p>
          Your table stays on this device.
          <br />
          <span>No account. Just your next move.</span>
        </p>
      </div>
    </aside>
  );
}

function SavedHands({
  hands,
  onRestore,
  onDelete,
  onNote,
  table,
  goTable,
}: {
  hands: SavedHand[];
  onRestore: (hand: SavedHand) => void;
  onDelete: (id: string) => void;
  onNote: (id: string, note: string) => void;
  table: TableState;
  goTable: () => void;
}) {
  const [search, setSearch] = useState("");
  const filtered = hands.filter((h) =>
    `${h.note} ${handName([...h.table.hero, ...h.table.board].filter((c): c is Card => !!c))} ${STREETS[h.table.street]}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      <div className="page-title">
        <div>
          <p className="eyebrow">Good decisions are worth revisiting.</p>
          <h1>
            Saved hands<span>.</span>
          </h1>
          <p className="page-subtitle">A little reflection. A lasting edge.</p>
        </div>
        <span className="count-badge">{hands.length} / 100 saved</span>
      </div>
      {!hands.length ? (
        <div className="empty-state">
          <Bookmark size={32} strokeWidth={1.3} />
          <h2>Your story starts at the table.</h2>
          <p>Save a hand to review your cards, setup, and thinking later.</p>
          <button className="primary-button" onClick={goTable}>
            Back to the table <ArrowRight size={16} />
          </button>
        </div>
      ) : (
        <>
          <label className="search-field">
            <span className="sr-only">Search saved hands</span>
            <input
              placeholder="Search notes, streets, or hand types…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span>{filtered.length} hands</span>
          </label>
          <div className="saved-grid">
            {filtered.map((h) => (
              <article className="saved-hand" key={h.id}>
                <div className="panel-top">
                  <span className="eyebrow">
                    {STREETS[h.table.street]} · {h.table.players.length + 1}{" "}
                    PLAYERS
                  </span>
                  <button
                    className="icon-button"
                    onClick={() => onDelete(h.id)}
                    aria-label={`Delete hand saved ${new Date(h.date).toLocaleString()}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <div className="saved-cards">
                  {h.table.hero.map((c, i) => (
                    <PlayingCard card={c} small key={i} />
                  ))}
                  <span className="saved-separator" />
                  {h.table.board.filter(Boolean).map((c, i) => (
                    <PlayingCard card={c} small key={i} />
                  ))}
                </div>
                <h3>
                  {handName(
                    [...h.table.hero, ...h.table.board].filter(
                      (c): c is Card => !!c,
                    ),
                  )}
                </h3>
                <p className="saved-meta">
                  <Clock3 size={12} />{" "}
                  {new Date(h.date).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                  })}{" "}
                  · Pot {money(h.table, h.table.pot)}
                </p>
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
                <button className="restore-button" onClick={() => onRestore(h)}>
                  Review at the table <ArrowUpRight size={16} />
                </button>
              </article>
            ))}
          </div>
          {!filtered.length && (
            <p className="muted">No hands match that search.</p>
          )}
        </>
      )}
      <p className="local-footnote">
        <ShieldCheck size={14} /> Saved only in this browser. Clearing site data
        removes your library.
        {table.example ? " Example hands can be saved too." : ""}
      </p>
    </>
  );
}

const lessons = [
  {
    n: "01",
    title: "Know the price.",
    body: "Pot odds tell you how often you need to win to justify a call. Divide your call by the pot after you call. A $10 call into a $30 pot needs 25% equity.",
    icon: "25%",
    sub: "required equity",
  },
  {
    n: "02",
    title: "Position is information.",
    body: "Acting later means seeing more decisions before making yours. The button acts last after the flop. Play tighter from early position and widen thoughtfully in late position.",
    icon: "BTN",
    sub: "the best seat",
  },
  {
    n: "03",
    title: "Play the player.",
    body: "A tight player’s range is usually stronger than a recreational player’s. River uses broad style priors. They are a starting point, not a substitute for observing the action.",
    icon: "5",
    sub: "player profiles",
  },
  {
    n: "04",
    title: "Size with a purpose.",
    body: "Value bets aim to be called by worse hands; bluffs aim to fold out better ones. River’s sizing is a study heuristic, not a solver output. Consider the actual betting history.",
    icon: "⅔",
    sub: "a pot-sized idea",
  },
];
function Playbook() {
  return (
    <>
      <div className="page-title">
        <div>
          <p className="eyebrow">A better player, one hand at a time.</p>
          <h1>
            The playbook<span>.</span>
          </h1>
          <p className="page-subtitle">Small lessons. Better instincts.</p>
        </div>
        <BookOpen className="page-illustration" size={60} strokeWidth={0.7} />
      </div>
      <div className="lesson-grid">
        {lessons.map((l) => (
          <article className="lesson" key={l.n}>
            <span className="eyebrow">FIELD NOTE {l.n}</span>
            <div className="lesson-visual">
              <span>{l.icon}</span>
              <small>{l.sub}</small>
            </div>
            <h2>{l.title}</h2>
            <p>{l.body}</p>
          </article>
        ))}
      </div>
      <section className="ranking-panel">
        <div>
          <p className="eyebrow">KEEP THIS CLOSE</p>
          <h2>The hand hierarchy.</h2>
          <p>From the strongest hand to the simplest.</p>
        </div>
        <ol>
          {[
            "Royal flush",
            "Straight flush",
            "Four of a kind",
            "Full house",
            "Flush",
            "Straight",
            "Three of a kind",
            "Two pair",
            "One pair",
            "High card",
          ].map((h, i) => (
            <li key={h}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              {h}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function PhotoEntry({
  table,
  onApply,
  onClose,
}: {
  table: TableState;
  onApply: (t: TableState) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [ranks, setRanks] = useState<string[]>([]);
  const [draft, setDraft] = useState(() => clone(table));
  const [editing, setEditing] = useState<{
    hero: boolean;
    index: number;
  } | null>(null);
  const [error, setError] = useState("");
  const urlRef = useRef("");
  const workerRef = useRef<import("tesseract.js").Worker | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      URL.revokeObjectURL(urlRef.current);
      void workerRef.current?.terminate();
    };
  }, []);
  async function loadPhoto(file?: File) {
    if (!file) return;
    setError("");
    setRanks([]);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError(
        "Choose a JPEG, PNG, or WebP image. On iPhone, export HEIC as JPEG first.",
      );
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError("Choose a photo smaller than 15 MB.");
      return;
    }
    URL.revokeObjectURL(urlRef.current);
    const nextUrl = URL.createObjectURL(file);
    urlRef.current = nextUrl;
    setUrl(nextUrl);
    setBusy(true);
    setStatus("Preparing private, on-device text recognition…");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr",
        langPath: "/ocr",
        workerBlobURL: false,
        logger: (m) => {
          if (alive.current && m.status === "recognizing text")
            setStatus(
              `Reading printed card ranks… ${Math.round(m.progress * 100)}%`,
            );
        },
      });
      workerRef.current = worker;
      if (!alive.current) {
        await worker.terminate();
        return;
      }
      const img = new Image();
      img.src = nextUrl;
      await img.decode();
      const scale = Math.min(
        1,
        1600 / Math.max(img.naturalWidth, img.naturalHeight),
      );
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth * scale;
      canvas.height = img.naturalHeight * scale;
      canvas
        .getContext("2d")!
        .drawImage(img, 0, 0, canvas.width, canvas.height);
      await worker.setParameters({
        tessedit_pageseg_mode: "11" as import("tesseract.js").PSM,
      });
      const { data } = await worker.recognize(canvas);
      await worker.terminate();
      workerRef.current = null;
      if (alive.current) {
        setRanks([
          ...new Set(
            (data.text.toUpperCase().match(/\b(?:10|[AKQJT2-9])\b/g) || []).map(
              (r) => (r === "10" ? "T" : r),
            ),
          ),
        ]);
        setStatus(
          "Photo ready. Confirm every card and the player count below.",
        );
      }
    } catch {
      if (alive.current)
        setStatus(
          "Text recognition couldn’t read this photo. You can still use the photo to enter cards below.",
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <>
    <Modal
      title="Bring the table in."
      eyebrow="Photo-assisted setup"
      onClose={onClose}
      wide
    >
      <p className="muted">
        Upload a table photo, then confirm the cards. Your photo never leaves
        this browser.
      </p>
      <label className={`photo-upload ${url ? "has-photo" : ""}`}>
        {url ? (
          <img
            src={url}
            alt="Your uploaded poker table for reviewing the visible cards"
          />
        ) : (
          <>
            <ScanLine size={34} strokeWidth={1} />
            <strong>A clearer picture of your hand.</strong>
            <span>Choose a photo · JPEG, PNG, WebP · up to 15 MB</span>
          </>
        )}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => void loadPhoto(e.target.files?.[0])}
          disabled={busy}
          aria-label="Upload poker table photo"
        />
      </label>
      {url && (
        <div className="ocr-status">
          {busy ? (
            <LoaderCircle className="spin" size={16} />
          ) : (
            <CheckCheck size={16} />
          )}
          <span>{status}</span>
        </div>
      )}
      {ranks.length > 0 && (
        <p className="rank-hints">
          Possible printed ranks:{" "}
          {ranks.map((r) => (
            <span key={r}>{r === "T" ? "10" : r}</span>
          ))}
        </p>
      )}
      <div className="notice">
        <Info size={17} />
        <p>
          Text recognition offers rank hints, not reliable suit or seat
          detection. Choose the exact cards and player count before applying.
        </p>
      </div>
      <div className="editor-groups">
        <div>
          <p className="eyebrow">Your cards</p>
          <div className="card-row">
            {draft.hero.map((c, i) => (
              <PlayingCard
                card={c}
                small
                key={i}
                label={`Confirm hole card ${i + 1}`}
                onClick={() => setEditing({ hero: true, index: i })}
              />
            ))}
          </div>
        </div>
        <div>
          <p className="eyebrow">Community cards</p>
          <div className="card-row">
            {draft.board.map((c, i) => (
              <PlayingCard
                card={c}
                small
                key={i}
                label={`Confirm board card ${i + 1}`}
                onClick={() => setEditing({ hero: false, index: i })}
              />
            ))}
          </div>
        </div>
      </div>
      <label className="field">
        <span>Players, including you</span>
        <select
          value={draft.players.length + 1}
          onChange={(e) => {
            const count = Number(e.target.value) - 1;
            const players = Array.from(
              { length: count },
              (_, i) => draft.players[i] || newPlayer(i + 1),
            );
            setDraft({
              ...draft,
              players,
              dealer: Math.min(draft.dealer, count),
            });
          }}
        >
          {Array.from({ length: 8 }, (_, i) => (
            <option key={i} value={i + 2}>
              {i + 2} players
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button className="secondary-button" onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary-button"
          onClick={() => {
            const problem = tableError(draft);
            if (problem) {
              setError(problem);
              return;
            }
            onApply({ ...draft, example: false });
            onClose();
          }}
        >
          Confirm table <Check size={17} />
        </button>
      </div>
    </Modal>
    {editing && <CardEditor
      table={draft}
      initialHero={editing.hero}
      initialIndex={editing.index}
      onApply={setDraft}
      onClose={() => setEditing(null)}
    />}
    </>
  );
}

export default function App() {
  const [table, setTable] = useState(readTable);
  const [hands, setHands] = useState(readHands);
  const [page, setPage] = useState<Page>("table");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [result, setResult] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [toast, setToast] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [confirmHand, setConfirmHand] = useState<SavedHand | null>(null);
  const [deleteHand, setDeleteHand] = useState<string | null>(null);
  const requestId = useRef(0);
  const error = tableError(table);
  useEffect(() => {
    if (!persist("table", table)) setStorageError(true);
  }, [table]);
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === "river.web.hands.v1" || e.key === null) setHands(readHands());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const changeHands = (edit: (latest: SavedHand[]) => SavedHand[]) => {
    const next = edit(readHands(hands));
    if (!persist("hands", next)) setStorageError(true);
    setHands(next);
  };
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    const id = ++requestId.current;
    setResult(null);
    setAnalysisError("");
    if (error) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const worker = new Worker(
      new URL("./analysis.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = ({ data }) => {
      if (data.id !== requestId.current) return;
      setLoading(false);
      if (data.result) setResult(data.result);
      else setAnalysisError(data.error || "Try updating the table again.");
    };
    worker.onerror = () => {
      setLoading(false);
      setAnalysisError(
        "Analysis couldn’t finish. Refresh the page to try again.",
      );
    };
    worker.postMessage({ id, table });
    return () => worker.terminate();
  }, [table, error]);
  const update = (t: TableState) => setTable(normalizedTable(t));
  const changeStreet = (street: number) => {
    setTable(t => moveStreet(t, street));
    if (street !== table.street) setToast("New street: betting amounts reset. Review the pot and remaining stacks.");
  };
  const openCards = (hero: boolean, index: number) =>
    setSheet({ type: "cards", hero, index });
  const save = () => {
    if (error) {
      setToast("Complete your cards before saving this hand.");
      return;
    }
    if (readHands(hands).length >= 100) {
      setToast("Your library is full (100 hands). Delete a hand before saving another; no hands were removed.");
      return;
    }
    changeHands((h) =>
      [
        {
          id: localId(),
          date: new Date().toISOString(),
          table: clone(table),
          note: "",
        },
        ...h,
      ],
    );
    setToast("Hand saved. Find it in your library.");
  };
  const clear = () => {
    setTable((t) => ({
      ...t,
      hero: [null, null],
      board: [null, null, null, null, null],
      street: 0,
      pot: 0,
      toCall: 0,
      minRaise: t.bigBlind,
      committed: 0,
      aggressor: false,
      example: false,
      players: t.players.map((p) => ({
        ...p,
        active: true,
        preflop: "unknown",
        action: "none",
        committed: 0,
      })),
    }));
    setSheet(null);
    setToast("A fresh hand. Your table setup is unchanged.");
  };
  const cards = table.hero.filter((c): c is Card => !!c);
  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <button
            className="brand"
            onClick={() => setPage("table")}
            aria-label="River home"
          >
            <Spade size={25} fill="currentColor" strokeWidth={1} />
            <span>
              river<span className="brand-dot">.</span>
            </span>
            <small>POKER COPILOT</small>
          </button>
          <nav className="desktop-nav" aria-label="Main navigation">
            <button
              className={page === "table" ? "active" : ""}
              onClick={() => setPage("table")}
            >
              <Spade size={15} /> The table
            </button>
            <button
              className={page === "saved" ? "active" : ""}
              onClick={() => setPage("saved")}
            >
              <Bookmark size={15} /> Saved hands{" "}
              <span className="nav-count">{hands.length}</span>
            </button>
            <button
              className={page === "learn" ? "active" : ""}
              onClick={() => setPage("learn")}
            >
              <BookOpen size={15} /> Playbook
            </button>
          </nav>
          <div className="header-right">
            <span className="private-label">
              <span /> YOUR PRIVATE EDGE
            </span>
            <button
              className="icon-button mobile-scan"
              aria-label="Scan cards from a photo"
              onClick={() => setSheet({ type: "scan" })}
            >
              <ScanLine size={22} />
            </button>
          </div>
        </div>
      </header>
      <main className={`main-content page-${page}`}>
        {storageError && (
          <div className="storage-warning" role="alert">
            Browser storage is unavailable or full. Changes will only last until
            you close this page.
          </div>
        )}
        {page === "table" ? (
          <>
            <div className="page-title">
              <div>
                <p className="eyebrow">YOUR NEXT MOVE, CLEARER.</p>
                <h1>
                  At the table<span>.</span>
                </h1>
                <p className="page-subtitle">
                  Less second-guessing. More intention.
                </p>
              </div>
              <div className="heading-actions">
                <button
                  className="secondary-button scan-button"
                  onClick={() => setSheet({ type: "scan" })}
                >
                  <ScanLine size={17} /> Scan table
                </button>
                <button
                  className="primary-button setup-button"
                  onClick={() => setSheet({ type: "setup" })}
                >
                  <SlidersHorizontal size={16} />
                  <span>Table setup</span>
                </button>
              </div>
            </div>
            <div className="workspace">
              <section
                className="table-column"
                aria-label="Poker table and hand"
              >
                <div className="table-toolbar">
                  <div
                    className="segmented streets"
                    aria-label="Current betting street"
                  >
                    {STREETS.map((street, i) => (
                      <button
                        aria-pressed={table.street === i}
                        className={table.street === i ? "active" : ""}
                        key={street}
                        onClick={() => changeStreet(i)}
                      >
                        {street}
                      </button>
                    ))}
                  </div>
                  <span className={`hand-badge ${table.example ? "" : "live"}`}>
                    <span />
                    {table.example ? "EXAMPLE HAND" : "YOUR HAND"}
                  </span>
                </div>
                <PokerTable
                  table={table}
                  onCards={openCards}
                  onPlayer={(i) => setSheet({ type: "setup", player: i })}
                />
                <div className="hero-panel">
                  <div className="hero-panel-cards">
                    {table.hero.map((card, i) => (
                      <PlayingCard
                        key={i}
                        card={card}
                        label={`Your hole card ${i + 1}: ${cardName(card)}. Edit cards`}
                        onClick={() => openCards(true, i)}
                      />
                    ))}
                  </div>
                  <div className="hero-description">
                    <p className="eyebrow">
                      YOUR HAND <span>· {position(table)}</span>
                    </p>
                    <h3>
                      {cards.length === 2
                        ? handName([
                            ...cards,
                            ...table.board.filter((c): c is Card => !!c),
                          ])
                        : "The possibilities are open."}
                    </h3>
                    <p>
                      {cards.length === 2
                        ? `${cards.map((c) => `${c[0] === "T" ? "10" : c[0]}${SYMBOLS[c[1]]}`).join("  ")} · Tap your cards to make a change`
                        : "Tap a card to enter your starting hand"}
                    </p>
                  </div>
                  <button
                    className="round-edit"
                    onClick={() => openCards(true, 0)}
                    aria-label="Edit your hole cards"
                  >
                    <ArrowUpRight size={20} />
                  </button>
                </div>
                <button
                  className="amounts-panel"
                  onClick={() => setSheet({ type: "setup" })}
                  aria-label="Edit pot, amount to call, and remaining stack"
                >
                  {[
                    ["CURRENT POT", table.pot],
                    ["TO CALL", table.toCall],
                    ["YOUR STACK", table.stack],
                  ].map(([label, value]) => (
                    <span className="amount-stat" key={label}>
                      <span className="eyebrow">{label}</span>
                      <strong>{money(table, Number(value))}</strong>
                      <small>
                        {label === "CURRENT POT"
                          ? "on the table"
                          : label === "TO CALL"
                            ? "to stay in"
                            : `${(Number(value) / table.bigBlind).toFixed(Number(value) % table.bigBlind ? 1 : 0)} big blinds`}
                      </small>
                    </span>
                  ))}
                </button>
                <div className="table-bottom-actions">
                  <button
                    className="text-button"
                    onClick={save}
                    disabled={!!error}
                  >
                    <Bookmark size={16} /> Save this hand
                  </button>
                  <button
                    className="text-button muted"
                    onClick={() => setSheet({ type: "new" })}
                  >
                    <RotateCcw size={14} /> New hand
                  </button>
                </div>
              </section>
              <Advice
                table={table}
                result={result}
                loading={loading}
                error={error || analysisError}
                onMethod={() => setSheet({ type: "method" })}
              />
            </div>
            {table.example && (
              <div className="example-note">
                <div>
                  <span className="example-icon">
                    <Layers3 size={18} />
                  </span>
                  <p>
                    <strong>A hand to get you started.</strong> You’re looking
                    at an example. Tap any card, player, or amount to make it
                    yours.
                  </p>
                </div>
                <button onClick={() => setSheet({ type: "new" })}>
                  Start fresh <ArrowRight size={15} />
                </button>
              </div>
            )}
          </>
        ) : page === "saved" ? (
          <SavedHands
            hands={hands}
            table={table}
            goTable={() => setPage("table")}
            onRestore={setConfirmHand}
            onDelete={setDeleteHand}
            onNote={(id, note) =>
              changeHands((h) => h.map((x) => (x.id === id ? { ...x, note } : x)))
            }
          />
        ) : (
          <Playbook />
        )}
        <footer className="site-footer">
          <span>
            <Spade size={12} fill="currentColor" /> Thoughtful poker. One hand
            at a time.
          </span>
          <p>A study companion, not a guarantee. Use only where permitted.</p>
          <a
            href="https://app.devin.ai/sessions/65105d85d9ca41249b627d8e9521af4c"
            target="_blank"
            rel="noreferrer"
          >
            Request changes <ExternalLink size={11} />
          </a>
        </footer>
      </main>
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button
          className={page === "table" ? "active" : ""}
          onClick={() => setPage("table")}
        >
          <Spade size={21} />
          Table
        </button>
        <button
          className={page === "saved" ? "active" : ""}
          onClick={() => setPage("saved")}
        >
          <Bookmark size={21} />
          Saved hands
        </button>
        <button
          className={page === "learn" ? "active" : ""}
          onClick={() => setPage("learn")}
        >
          <BookOpen size={21} />
          Playbook
        </button>
      </nav>
      {toast && (
        <div className="toast" role="status">
          <CheckCheck size={18} />
          {toast}
          <button
            onClick={() => setToast("")}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}
      {sheet?.type === "cards" && (
        <CardEditor
          table={table}
          initialHero={sheet.hero}
          initialIndex={sheet.index}
          onApply={update}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.type === "setup" && (
        <Setup
          table={table}
          player={sheet.player}
          onApply={update}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.type === "scan" && (
        <PhotoEntry
          table={table}
          onApply={update}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.type === "new" && (
        <Modal
          title="A fresh start?"
          eyebrow="THE NEXT HAND"
          onClose={() => setSheet(null)}
        >
          <p className="muted">
            Clear your cards, pot, and amount to call. Your player profiles and
            stakes stay. Save this hand first if you want to keep it.
          </p>
          <div className="modal-actions">
            <button className="secondary-button" onClick={() => setSheet(null)}>
              Keep playing
            </button>
            <button className="primary-button" onClick={clear}>
              Start new hand <ArrowRight size={16} />
            </button>
          </div>
        </Modal>
      )}
      {sheet?.type === "method" && (
        <Modal
          title="An estimate. Not a crystal ball."
          eyebrow="HOW RIVER THINKS"
          onClose={() => setSheet(null)}
        >
          <div className="method-content">
            <p>
              River simulates 4,500 possible deals in a background worker,
              evaluates the best five-card hand, and shares tied pots correctly.
              Equity is an estimate and can vary by a few percentage points.
            </p>
            <h3>The players matter.</h3>
            <p>
              River uses the same profile ranges and decision rules as the
              native app: unknown, recreational, regular, tight, and aggressive.
              Seat position and the actions in table setup narrow those ranges.
              They are assumptions, not observed cards.
            </p>
            <h3>From equity to a decision.</h3>
            <p>
              The price to call is your call ÷ (current pot + call). Call EV
              assumes no further betting. Bet and raise sizes use a
              value-oriented heuristic with minimum-bet and stack limits, not a
              GTO solver.
            </p>
            <h3>What this doesn’t know.</h3>
            <p>
              Full betting sequences, exact fold equity, rake, side pots,
              opponent stack sizes, and tournament ICM are not modeled. A multiway all-in with
              unequal contributions needs a dedicated side-pot calculator.
            </p>
            <div className="notice">
              <Info size={16} />
              <p>
                For learning and reviewing hands. Recommendations are not
                promises of profit.
              </p>
            </div>
          </div>
          <button
            className="primary-button full-width"
            onClick={() => setSheet(null)}
          >
            Back to the table <ArrowRight size={16} />
          </button>
        </Modal>
      )}
      {confirmHand && (
        <Modal title="Revisit this hand?" onClose={() => setConfirmHand(null)}>
          <p className="muted">
            This replaces your current table. Your saved library is unchanged.
          </p>
          <div className="modal-actions">
            <button
              className="secondary-button"
              onClick={() => setConfirmHand(null)}
            >
              Cancel
            </button>
            <button
              className="primary-button"
              onClick={() => {
                setTable(clone(confirmHand.table));
                setConfirmHand(null);
                setPage("table");
                setToast("Saved hand restored.");
              }}
            >
              Restore hand <Copy size={16} />
            </button>
          </div>
        </Modal>
      )}
      {deleteHand && (
        <Modal title="Let this hand go?" onClose={() => setDeleteHand(null)}>
          <p className="muted">
            The hand and its study note will be removed from your saved library.
          </p>
          <div className="modal-actions">
            <button
              className="secondary-button"
              onClick={() => setDeleteHand(null)}
            >
              Keep it
            </button>
            <button
              className="primary-button"
              onClick={() => {
                changeHands((h) => h.filter((x) => x.id !== deleteHand));
                setDeleteHand(null);
                setToast("Hand removed from your library.");
              }}
            >
              Delete hand <Trash2 size={16} />
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
