import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  ArrowRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  Eye,
  EyeOff,
  LoaderCircle,
  Pencil,
  Plus,
  Minus,
  RotateCcw,
  Settings2,
  ListRestart,
  SkipForward,
  Sparkles,
  StickyNote,
  Undo2,
  Zap,
} from "lucide-react";
import { Modal, PlayingCard } from "./components";
import { loadPreset, regularPatch } from "./presets";
import type { TablePreset } from "./presets";
import { SavedTables, SeatRegulars } from "./SavedTables";
import { OutsDrawer } from "./OutsDrawer";
import { StreetPlanDrawer } from "./StreetPlanDrawer";
import { luckLine, luckTable, summarise, winnersFromCards } from "./luck";
import type { LuckRow } from "./luck";
import { Chip, ChipStack, DealerButton, HowCalculated, Sprites, Tips, tipsFor } from "./Insights";
import { GLOSSARY, Term } from "./glossary";
import {
  STREET_NAMES,
  act,
  addSeatBuyIn,
  boardNeeded,
  deal,
  dealerForHeroPosition,
  describe,
  foldToHero,
  heroSeat,
  lastBuyIn,
  legal,
  newSeats,
  net,
  nextDefault,
  pot,
  rebuy,
  removeBuyIn,
  canRemoveBuyIn,
  carrySession,
  positionOf,
  positionsFor,
  settle,
  startHand,
  totalBuyIns,
} from "./live";
import type { LiveConfig, LiveHand, LiveSeat } from "./live";
import type { Analysis } from "./engine";
import { encode, evaluate } from "./evaluator";
import { CURRENCIES, RANKS, SEAT_NOTE_LIMIT, STYLES, SUITS, SYMBOLS, TENDENCY_PRESETS, formatAmount, isTendency, seatNote } from "./types";
import type { Card, Style } from "./types";

const avatarText = (name: string) => /^Seat (\d+)$/.exec(name)?.[1] ?? name.slice(0, 1).toUpperCase();
const RANK_WORD: Record<number, [string, string]> = {
  14: ["Ace", "Aces"], 13: ["King", "Kings"], 12: ["Queen", "Queens"], 11: ["Jack", "Jacks"], 10: ["Ten", "Tens"],
  9: ["Nine", "Nines"], 8: ["Eight", "Eights"], 7: ["Seven", "Sevens"], 6: ["Six", "Sixes"], 5: ["Five", "Fives"],
  4: ["Four", "Fours"], 3: ["Three", "Threes"], 2: ["Two", "Twos"],
};
const rankValue = (c: Card) => "23456789TJQKA".indexOf(c[0]) + 2;
/** "Ace-King suited", "Pair of Kings", "Kings full of Eights"… */
export function describeHand(hero: Card[], board: Card[]) {
  if (board.length < 3) {
    const [a, b] = [...hero].sort((x, y) => rankValue(y) - rankValue(x));
    if (a[0] === b[0]) return `Pocket ${RANK_WORD[rankValue(a)][1]}`;
    return `${RANK_WORD[rankValue(a)][0]}-${RANK_WORD[rankValue(b)][0]} ${a[1] === b[1] ? "suited" : "offsuit"}`;
  }
  const score = evaluate([...hero, ...board].map(encode));
  const cat = Math.floor(score / 15 ** 5);
  const d = (i: number) => Math.floor(score / 15 ** (4 - i)) % 15;
  const one = (i: number) => RANK_WORD[d(i)]?.[0] ?? "";
  const many = (i: number) => RANK_WORD[d(i)]?.[1] ?? "";
  switch (cat) {
    case 0: return `${one(0)} high`;
    case 1: return `Pair of ${many(0)}`;
    case 2: return `Two pair, ${many(0)} and ${many(1)}`;
    case 3: return `Three ${many(0)}`;
    case 4: return `${one(0)}-high straight`;
    case 5: return `${one(0)}-high flush`;
    case 6: return `${many(0)} full of ${many(1)}`;
    case 7: return `Four ${many(0)}`;
    default: return d(0) === 14 ? "Royal flush" : `${one(0)}-high straight flush`;
  }
}
function friendlyError(error: string) {
  const names = (re: RegExp) => re.exec(error)?.[1] ?? "your opponent";
  if (/River value\/bluff range needed/.test(error))
    return `A river bet is usually either a strong hand or a bluff, and ${names(/needed for (.+?)\./)}’s style alone can’t tell which. River can estimate against a typical river-betting range instead.`;
  if (/Complex re-raise/.test(error))
    return `There’s been a lot of re-raising. ${names(/ranges for (.+?) in/)} likely holds a narrow, strong range that River can’t infer from style alone.`;
  return error;
}
const STYLE_HINTS: Record<Style, string> = {
  Unknown: "No read yet. River assumes an average player.",
  Newbie: "Brand new: plays any ace, pair, picture cards or suited hand, calls a lot, rarely raises or bluffs. Bet your good hands; don’t bluff them.",
  Recreational: "Plays for fun: many hands, lots of calling, not many raises.",
  Regular: "Solid, thinking player: fairly few hands, mostly raises.",
  Tight: "Plays very few hands. When they bet, they usually have it.",
  Aggressive: "Bets and raises a lot, including bluffs.",
  Loose: "Plays a wide range of hands and often keeps calling.",
  Passive: "Calls more than they raise. Pay attention when they bet.",
  Nit: GLOSSARY.Nit.def,
  TAG: GLOSSARY.TAG.def,
  LAG: GLOSSARY.LAG.def,
  "Calling Station": GLOSSARY["Calling Station"].def,
  Maniac: GLOSSARY.Maniac.def,
};
const OTHER_STYLES = STYLES.filter(style => !isTendency(style));
const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function makeMoney(currency: string) {
  return (n: number) => formatAmount(currency, n);
}

function useTween(value: number, ms = 420) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduced()) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const cur = a + (value - a) * (1 - Math.pow(1 - p, 3));
      from.current = cur;
      setShown(cur);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

// ---- card picker ----------------------------------------------------------

export function CardPicker({
  count,
  value,
  used,
  onChange,
  onDone,
}: {
  count: number;
  value: Card[];
  used: Set<Card>;
  onChange: (cards: Card[]) => void;
  onDone?: (cards: Card[]) => void;
}) {
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const toggle = (c: Card) => {
    const next = value.includes(c) ? value.filter((x) => x !== c) : value.length < count ? [...value, c] : [...value.slice(0, count - 1), c];
    onChange(next);
    window.clearTimeout(timer.current);
    if (next.length === count && onDone) timer.current = window.setTimeout(() => onDone(next), 260);
  };
  return (
    <div className="picker">
      <div className="picker-slots" aria-live="polite">
        {Array.from({ length: count }, (_, i) => (
          <span key={`${i}-${value[i] ?? ""}`} className={`picker-slot ${value[i] ? "filled" : ""}`}>
            <PlayingCard small card={value[i] ?? null} onClick={value[i] ? () => toggle(value[i]) : undefined} label={value[i] ? `Remove ${value[i]}` : `Card ${i + 1} not chosen`} />
          </span>
        ))}
        <span className="picker-hint">{value.length < count ? `Tap ${count - value.length} more` : "Got it"}</span>
      </div>
      <div className="picker-grid" role="group" aria-label="Choose cards">
        {SUITS.map((s) => (
          <div className={`picker-row ${"hd".includes(s) ? "red" : ""}`} key={s}>
            {RANKS.map((r) => {
              const c = `${r}${s}`;
              const picked = value.indexOf(c);
              return (
                <button
                  type="button"
                  key={c}
                  className={`pcard ${picked >= 0 ? "on" : ""}`}
                  disabled={used.has(c) && picked < 0}
                  aria-pressed={picked >= 0}
                  aria-label={`${r === "T" ? "10" : r} of ${({ s: "spades", h: "hearts", c: "clubs", d: "diamonds" } as Record<string, string>)[s]}`}
                  onClick={() => toggle(c)}
                >
                  <b>{r === "T" ? "10" : r}</b>
                  <i>{SYMBOLS[s]}</i>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- setup wizard ---------------------------------------------------------

const BLIND_PRESETS: [number, number][] = [
  [1, 2],
  [2, 5],
  [5, 10],
  [10, 20],
  [25, 50],
  [50, 100],
];
const FRIENDLY: Record<string, string> = {
  UTG: "first to act",
  "UTG+1": "early",
  "UTG+2": "early",
  "UTG+3": "middle",
  LJ: "middle",
  HJ: "middle-late",
  CO: "late",
  BTN: "acts last",
  "BTN/SB": "button + small blind",
  SB: "posts small blind",
  BB: "posts big blind",
};

function MiniTable({ seats, dealer }: { seats: number; dealer: number }) {
  const faux = Array.from({ length: seats }, () => ({}) as LiveSeat);
  return (
    <div className="mini-table" aria-hidden="true">
      <div className="mini-felt" />
      {Array.from({ length: seats }, (_, i) => {
        const a = Math.PI / 2 + (i / seats) * Math.PI * 2;
        return (
          <span key={i} className={`mini-seat ${i === 0 ? "me" : ""}`} style={{ left: `${50 + Math.cos(a) * 44}%`, top: `${50 + Math.sin(a) * 40}%` }}>
            {i === 0 ? "You" : positionOf({ seats: faux, dealer }, i).replace("/SB", "")}
            {i === dealer && <em className="mini-d">D</em>}
          </span>
        );
      })}
    </div>
  );
}

export function updateStartingStacks(seats: LiveSeat[], buyIn: number, editedStacks: ReadonlySet<string>) {
  return seats.map(seat => {
    const additional = seat.buyInAmounts?.slice(1) ?? [];
    return {
      ...seat,
      stack: editedStacks.has(seat.id) ? seat.stack : r2(buyIn + additional.reduce((sum, amount) => sum + amount, 0)),
      buyInAmounts: [buyIn, ...additional],
    };
  });
}

/** Starting stacks for a preset. Mid-game stacks include winnings, so only hand-edited ones count. */
export function presetStacks(seats: LiveSeat[], buyIn: number, editedStacks: ReadonlySet<string>, carry: boolean) {
  return seats.map(seat => (!carry || editedStacks.has(seat.id) ? seat.stack : buyIn));
}

export function SetupWizard({
  live,
  mode,
  onStart,
  onClose,
}: {
  live: LiveHand | null;
  mode: "new" | "next" | "settings" | "reset";
  onStart: (h: LiveHand) => void;
  onClose: () => void;
}) {
  const base: LiveConfig = live?.config ?? { players: 6, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "CHIPS" };
  // next: same game, button moves · settings: same game, edit blinds/players · reset/new: a fresh table
  const [loadedPreset, setLoadedPreset] = useState(false);
  const carry = !loadedPreset && !!live && (mode === "next" || mode === "settings");
  const [step, setStep] = useState(mode === "next" && live ? 1 : 0);
  const [dir, setDir] = useState(1);
  const [config, setConfig] = useState<LiveConfig>(base);
  const [seats, setSeats] = useState<LiveSeat[]>(() => (carry && live ? live.seats.map((s) => ({ ...s })) : newSeats(base)));
  const editedStacks = useRef(new Set<string>());
  const [dealer, setDealer] = useState(() => (carry && live ? (live.dealer + 1) % live.seats.length : dealerForHeroPosition(base.players, "BTN")));
  const [cards, setCards] = useState<Card[]>([]);
  const [custom, setCustom] = useState(!BLIND_PRESETS.some(([s, b]) => s === base.smallBlind && b === base.bigBlind));
  const [showPlayers, setShowPlayers] = useState(false);
  const count = config.players;
  const heroPos = positionOf({ seats, dealer: dealer % count }, 0);
  const faux = seats.length === count ? seats : newSeats(config, seats);
  const first = useMemo(() => startHand(config, dealer % count, [null, null], faux).toAct, [config, dealer, count, faux]);
  const valid = config.bigBlind > 0 && config.smallBlind > 0 && config.smallBlind <= config.bigBlind && config.buyIn >= config.bigBlind;
  const updateBuyIn = (buyIn: number) => {
    if (!carry) setSeats(prev => updateStartingStacks(prev, buyIn, editedStacks.current));
  };
  const applyPreset = (preset: TablePreset) => {
    const next = loadPreset(preset, seats);
    setConfig(next.config);
    setSeats(next.seats);
    editedStacks.current = new Set(next.seats.filter((s) => s.stack !== next.config.buyIn).map((s) => s.id));
    setCustom(!BLIND_PRESETS.some(([s, b]) => s === next.config.smallBlind && b === next.config.bigBlind));
    setDealer(dealerForHeroPosition(next.config.players, positionsFor(next.config.players).includes(heroPos) ? heroPos : "BTN"));
    setLoadedPreset(true);
  };
  const setCount = (players: number) => {
    const label = heroPos;
    setConfig({ ...config, players });
    setSeats((prev) => newSeats({ ...config, players }, prev));
    const keep = positionsFor(players).includes(label) ? label : "BTN";
    setDealer(dealerForHeroPosition(players, keep));
  };
  const go = (next: number) => {
    setDir(next > step ? 1 : -1);
    setStep(next);
  };
  const begin = (hero: Card[]) => {
    const h = startHand(config, dealer % count, [hero[0] ?? null, hero[1] ?? null], seats.length === count ? seats : newSeats(config, seats), carry && live ? live.handNo + 1 : 1, carry && live ? carrySession(live) : []);
    onStart(h);
  };
  const titles = ["Set the table", "Where are you sitting?", "Your cards"];
  return (
    <Modal title={titles[step]} eyebrow={carry && live ? `HAND #${live.handNo + 1}${mode === "settings" ? " · TABLE SETTINGS" : ""}` : `${mode === "reset" ? "FRESH TABLE" : "NEW TABLE"} · STEP ${step + 1} OF 3`} onClose={onClose} wide>
      <div className="wizard-dots" aria-hidden="true">
        {titles.map((_, i) => (
          <span key={i} className={i === step ? "on" : i < step ? "done" : ""} />
        ))}
      </div>
      <div key={step} className={`wizard-step ${dir > 0 ? "fwd" : "back"}`}>
        {step === 0 && (
          <div className="wizard-body">
            <SavedTables config={config} stacks={presetStacks(faux, config.buyIn, editedStacks.current, carry)} valid={valid} onLoad={applyPreset} />
            <fieldset className="wfield">
              <legend>How many players, including you?</legend>
              <div className="pill-row">
                {Array.from({ length: 9 }, (_, i) => i + 2).map((n) => (
                  <button type="button" key={n} className={`pill ${count === n ? "on" : ""}`} aria-pressed={count === n} onClick={() => setCount(n)}>
                    {n}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="wfield">
              <legend>
                <Term k="blinds">Blinds</Term> <span className="legend-note">small / big</span>
              </legend>
              <div className="pill-row">
                {BLIND_PRESETS.map(([s, b]) => (
                  <button
                    type="button"
                    key={b}
                    className={`pill wide ${!custom && config.smallBlind === s && config.bigBlind === b ? "on" : ""}`}
                    onClick={() => {
                      setCustom(false);
                      const buyIn = config.buyIn === config.bigBlind * 100 || !live ? b * 100 : config.buyIn;
                      setConfig({ ...config, smallBlind: s, bigBlind: b, buyIn });
                      updateBuyIn(buyIn);
                    }}
                  >
                    {s}/{b}
                  </button>
                ))}
                <button type="button" className={`pill wide ${custom ? "on" : ""}`} onClick={() => setCustom(true)}>
                  Custom
                </button>
              </div>
              {custom && (
                <div className="wfield-row grow-in">
                  <label className="wlabel">
                    <span><Term k="smallBlind">Small blind</Term></span>
                    <input type="number" inputMode="decimal" min="0.01" step="0.01" value={config.smallBlind} onChange={(e) => setConfig({ ...config, smallBlind: Number(e.target.value) })} />
                  </label>
                  <label className="wlabel">
                    <span><Term k="bigBlind">Big blind</Term></span>
                    <input type="number" inputMode="decimal" min="0.01" step="0.01" value={config.bigBlind} onChange={(e) => setConfig({ ...config, bigBlind: Number(e.target.value) })} />
                  </label>
                </div>
              )}
            </fieldset>
            <fieldset className="wfield">
              <legend><Term k="buyIn">Buy-in</Term> <span className="legend-note">chips everyone starts with</span></legend>
              <div className="wfield-row">
                <label className="wlabel">
                  <span className="sr-only">Buy-in amount</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    value={config.buyIn}
                    onChange={(e) => {
                      const buyIn = Number(e.target.value);
                      setConfig({ ...config, buyIn });
                      updateBuyIn(buyIn);
                    }}
                  />
                </label>
                <div className="pill-row tight">
                  {[50, 100, 200].map((m) => (
                    <button
                      type="button"
                      key={m}
                      className={`pill ${config.buyIn === m * config.bigBlind ? "on" : ""}`}
                      onClick={() => {
                        const buyIn = m * config.bigBlind;
                        setConfig({ ...config, buyIn });
                        updateBuyIn(buyIn);
                      }}
                    >
                      {m} BB
                    </button>
                  ))}
                </div>
                <select aria-label="Currency" value={config.currency} onChange={(e) => setConfig({ ...config, currency: e.target.value })}>
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>{c === "CHIPS" ? "Chips" : c}</option>
                  ))}
                </select>
              </div>
            </fieldset>
            {!valid && <p className="error">The big blind must be at least the small blind, and the buy-in at least one big blind.</p>}
          </div>
        )}
        {step === 1 && (
          <div className="wizard-body">
            <MiniTable seats={count} dealer={dealer % count} />
            <fieldset className="wfield">
              <legend>
                Your <Term k="position">position</Term> this hand
              </legend>
              <div className="pos-grid">
                {positionsFor(count).map((label) => (
                  <button
                    type="button"
                    key={label}
                    className={`pos ${heroPos === label ? "on" : ""}`}
                    aria-pressed={heroPos === label}
                    onClick={() => setDealer(dealerForHeroPosition(count, label))}
                  >
                    <strong>{label}</strong>
                    <small>{FRIENDLY[label] ?? ""}</small>
                  </button>
                ))}
              </div>
              <p className="wizard-note">
                {GLOSSARY[heroPos]?.def ?? ""}{" "}
                {first === heroSeat ? <b>You act first.</b> : first !== null ? <>First to act: <b>{seats[first]?.name ?? `Seat ${first + 1}`}</b> ({positionOf({ seats: faux, dealer: dealer % count }, first)}).</> : null}
              </p>
            </fieldset>
            <button type="button" className="disclose" aria-expanded={showPlayers} onClick={() => setShowPlayers(!showPlayers)}>
              <ChevronRight size={14} className={showPlayers ? "rot" : ""} /> Players, stacks & styles
            </button>
            {showPlayers && (
              <div className="player-list grow-in">
                {faux.map((s, i) =>
                  i === 0 ? null : (
                    <div className="player-row" key={s.id}>
                      <span className="pos-tag">{positionOf({ seats: faux, dealer: dealer % count }, i)}</span>
                      <input aria-label={`Seat ${i + 1} name`} maxLength={30} value={s.name} onChange={(e) => setSeats(faux.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      <input aria-label={`${s.name} stack`} type="number" min="0" inputMode="decimal" value={s.stack} onChange={(e) => {
                        editedStacks.current.add(s.id);
                        setSeats(faux.map((x, j) => j === i ? { ...x, stack: Number(e.target.value) } : x));
                      }} />
                      <select aria-label={`${s.name} style`} value={s.style} onChange={(e) => setSeats(faux.map((x, j) => (j === i ? { ...x, style: e.target.value as Style } : x)))}>
                        {STYLES.map((st) => (
                          <option key={st}>{st}</option>
                        ))}
                      </select>
                      <button type="button" className="pill rebuy-pill" aria-label={`Add a buy-in for ${s.name}`} onClick={() => setSeats(faux.map((x, j) => j === i ? addSeatBuyIn(x, config.buyIn) : x))}>
                        <Plus size={14} /> {(s.buyIns ?? 1) > 1 ? `×${s.buyIns}` : "Rebuy"}
                      </button>
                    </div>
                  ),
                )}
                <p className="wizard-note small">
                  <Term k="style">Style</Term> helps River guess what hands someone plays. Leave “Unknown” if unsure.
                </p>
              </div>
            )}
          </div>
        )}
        {step === 2 && (
          <div className="wizard-body">
            <p className="wizard-note">
              Tap your two <Term k="holeCards">hole cards</Term>. The hand starts as soon as you pick the second one.
            </p>
            <CardPicker count={2} value={cards} used={new Set()} onChange={setCards} onDone={begin} />
          </div>
        )}
      </div>
      <div className="modal-actions wizard-actions">
        {step > 0 ? (
          <button type="button" className="secondary-button" onClick={() => go(step - 1)}>
            <ChevronLeft size={16} /> {mode === "next" && step === 1 ? "Table settings" : "Back"}
          </button>
        ) : (
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
        )}
        {step < 2 ? (
          <button type="button" className="primary-button" disabled={!valid} onClick={() => go(step + 1)}>
            Continue <ArrowRight size={16} />
          </button>
        ) : (
          <button type="button" className="primary-button" onClick={() => begin(cards)}>
            {cards.length === 2 ? "Start hand" : "Skip, add cards later"} <ArrowRight size={16} />
          </button>
        )}
      </div>
    </Modal>
  );
}

// ---- table ----------------------------------------------------------------

function lastAction(h: LiveHand, seat: number) {
  for (let i = h.log.length - 1; i >= 0; i--) {
    const a = h.log[i];
    if (a.street !== h.street) break;
    if (a.seat === seat && a.kind !== "post") return a;
  }
  return null;
}

function CardBack({ small }: { small?: boolean }) {
  return <span className={`card-back ${small ? "small" : ""}`} aria-hidden="true" />;
}

function Felt({ h, money, onSeat, hidden }: { h: LiveHand; money: (n: number) => string; onSeat: (i: number) => void; hidden: boolean }) {
  const count = h.seats.length;
  const shownPot = useTween(pot(h));
  const dealt = [0, 3, 4, 5][h.street];
  return (
    <div className={`live-scene seats-${count}`}>
      <div className="live-felt">
        <div className="live-center">
          <span className="street-chip" key={h.street}>
            <Term k={STREET_NAMES[h.street]}>{STREET_NAMES[h.street].toUpperCase()}</Term>
          </span>
          <div className="live-board">
            {h.board.map((c, i) =>
              i < dealt && c ? (
                <span className="deal-in" key={`${c}-${i}`} style={{ "--d": `${(i % 3) * 70}ms` } as CSSProperties}>
                  <PlayingCard small card={c} />
                </span>
              ) : (
                <span className="board-ghost" key={`g${i}`} />
              ),
            )}
          </div>
          <div className="live-pot" aria-live="polite">
            <ChipStack amount={pot(h)} bb={h.config.bigBlind} size={24} />
            <span>
              <small><Term k="pot">POT</Term></small>
              <strong key={pot(h)} className="bump">{money(r2(shownPot))}</strong>
            </span>
          </div>
        </div>
      </div>
      {h.hero.some(Boolean) && (
        <div className="hero-mini" aria-hidden="true">
          {h.hero.map((c, i) => (hidden || !c ? <CardBack small key={i} /> : <PlayingCard small key={`${i}-${c}`} card={c} />))}
        </div>
      )}
      {h.seats.map((s, i) => {
        const a = Math.PI / 2 + (i / count) * Math.PI * 2;
        const x = Math.cos(a);
        const y = Math.sin(a);
        const acting = h.toAct === i && h.stage === "betting";
        const last = lastAction(h, i);
        const pos = positionOf(h, i);
        const winner = h.stage === "over" && (h.payouts?.[i] ?? 0) > 0;
        return (
          <div key={s.id}>
            <button
              type="button"
              className={`lseat ${i === heroSeat ? "hero" : ""} ${acting ? "acting" : ""} ${s.folded ? "folded" : ""} ${winner ? "winner" : ""}`}
              style={{ "--seat-x": `${50 + x * 46}%`, top: `${50 + y * 43}%` } as CSSProperties}
              onClick={() => onSeat(i)}
              aria-label={`${i === heroSeat ? "You" : s.name}, ${pos}, stack ${money(s.stack)}${s.style !== "Unknown" ? `, ${s.style}` : ""}${s.note ? ", has note" : ""}${s.folded ? ", folded" : ""}${acting ? ", to act" : ""}. Edit seat`}
            >
              <span className="lseat-avatar">
                {i === heroSeat ? "You" : avatarText(s.name)}
                {h.dealer === i && <span className="dchip"><DealerButton size={22} /></span>}
                {(s.style !== "Unknown" || s.note) && (
                  <span className="lseat-read" aria-hidden="true">
                    {s.style === "Calling Station" ? "Station" : s.style !== "Unknown" && s.style}
                    {s.note && <StickyNote size={10} />}
                  </span>
                )}
              </span>
              {i !== heroSeat && <span className="lseat-name">{s.name}</span>}
              <span className="lseat-meta">
                <b>{pos}</b> <Chip size={12} tone={i} /> {s.stack === 0 && !s.folded && s.invested > 0 ? "ALL-IN" : money(s.stack)}
              </span>
              {last && (
                <span key={h.log.length} className={`lseat-tag t-${last.kind}`}>
                  {last.kind === "fold" ? "Fold" : last.kind === "check" ? "Check" : last.kind === "call" ? "Call" : last.kind === "bet" ? "Bet" : "Raise"}
                </span>
              )}
              {winner && <span className="lseat-tag t-win"><Crown size={10} /> +{money(h.payouts![i])}</span>}
            </button>
            {s.committed > 0 && h.stage !== "over" && (
              <span className="lbet" key={`${h.street}-${s.committed}`} style={{ "--bet-x": `${50 + x * 27}%`, "--bet-y": `${50 + y * 25}%` } as CSSProperties}>
                <ChipStack amount={s.committed} bb={h.config.bigBlind} size={16} />
                {money(s.committed)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---- turn dock ------------------------------------------------------------

type Rec = { kind: "fold" | "check" | "call" | "raise"; to?: number; label: string } | null;
/** Bet sizes snap to whole small blinds (easier to count out at a real table). */
export function snapToSB(h: LiveHand, x: number, rules = legal(h)) {
  const sb = h.config.smallBlind || h.config.bigBlind / 2;
  if (x >= rules.maxTo - 1e-9) return rules.maxTo;
  let v = Math.round(x / sb) * sb;
  if (v < rules.minTo - 1e-9) v = Math.ceil(rules.minTo / sb - 1e-9) * sb;
  return r2(Math.min(v, rules.maxTo));
}
const inSB = (h: LiveHand, x: number) => {
  const n = x / (h.config.smallBlind || h.config.bigBlind / 2);
  return Math.abs(n - Math.round(n)) < 1e-6 ? `${Math.round(n)} small blind${Math.round(n) === 1 ? "" : "s"}` : "";
};
function recommendation(h: LiveHand, result: Analysis | null, money: (n: number) => string): Rec {
  if (!result) return null;
  const me = h.seats[heroSeat];
  const rules = legal(h, heroSeat);
  switch (result.action) {
    case "Fold": return { kind: "fold", label: "Fold" };
    case "Check": return { kind: "check", label: "Check" };
    case "Call": return { kind: "call", label: `Call ${money(rules.toCall)}` };
    case "All-in": return { kind: rules.canRaise ? "raise" : "call", to: rules.maxTo, label: `All-in ${money(rules.maxTo)}` };
    default: {
      const to = snapToSB(h, me.committed + result.amount, rules);
      return { kind: "raise", to, label: `${rules.isBet ? "Bet" : "Raise to"} ${money(to)}` };
    }
  }
}

function Sizer({ h, money, initial, onConfirm, onCancel }: { h: LiveHand; money: (n: number) => string; initial?: number; onConfirm: (to: number) => void; onCancel: () => void }) {
  const rules = legal(h);
  const total = pot(h);
  const potRaise = (f: number) => snapToSB(h, rules.isBet ? total * f : h.currentBet + (total + rules.toCall) * f, rules);
  const [to, setTo] = useState(String(initial ?? snapToSB(h, rules.minTo, rules)));
  const value = Number(to);
  const ok = Number.isFinite(value) && value >= rules.minTo - 1e-9 && value <= rules.maxTo + 1e-9;
  const times = (m: number) => snapToSB(h, h.currentBet * m, rules);
  const sb = h.config.smallBlind || h.config.bigBlind / 2;
  /** One small blind up or down, landing on whole small blinds and staying within the legal range. */
  const bump = (dir: 1 | -1) => {
    const base = Number.isFinite(value) ? value : rules.minTo;
    const next = dir > 0 ? Math.floor(base / sb + 1e-9) * sb + sb : Math.ceil(base / sb - 1e-9) * sb - sb;
    return r2(Math.min(rules.maxTo, Math.max(rules.minTo, next)));
  };
  const presets: [string, number][] =
    h.street === 0
      ? [["Min", snapToSB(h, rules.minTo, rules)], ["2.5×", times(2.5)], ["3×", times(3)], ["4×", times(4)], ["All-in", rules.maxTo]]
      : [["Min", snapToSB(h, rules.minTo, rules)], ["½ pot", potRaise(0.5)], ["¾ pot", potRaise(0.75)], ["Pot", potRaise(1)], ["All-in", rules.maxTo]];
  return (
    <form
      className="sizer grow-in"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onConfirm(value);
      }}
    >
      <div className="pill-row">
        {presets.map(([label, amt]) => (
          <button type="button" key={label} className={`pill ${Math.abs(value - amt) < 0.005 ? "on" : ""}`} onClick={() => setTo(String(amt))}>
            {label}
            <small>{money(amt)}</small>
          </button>
        ))}
      </div>
      <label className="sizer-input">
        <span>
          <Term k={rules.isBet ? "bet" : "raiseTo"}>{rules.isBet ? "Bet amount" : "Raise to"}</Term>
          <small>
            <Term k="minRaise">min</Term> {money(rules.minTo)} · max {money(rules.maxTo)}
          </small>
          {ok && inSB(h, value) && <small className="sb-count">= {inSB(h, value)}</small>}
        </span>
        <span className="stepper">
          <button type="button" className="step-btn" aria-label={`Down one small blind (${money(sb)})`} disabled={Number.isFinite(value) && value <= rules.minTo + 1e-9} onClick={() => setTo(String(bump(-1)))}>
            <Minus size={18} />
          </button>
          {/* Arrow keys and spinner step by one small blind; any typed amount is still accepted. */}
          <input type="number" inputMode="decimal" step={sb} min={rules.minTo} max={rules.maxTo} value={to} onChange={(e) => setTo(e.target.value)} />
          <button type="button" className="step-btn" aria-label={`Up one small blind (${money(sb)})`} disabled={Number.isFinite(value) && value >= rules.maxTo - 1e-9} onClick={() => setTo(String(bump(1)))}>
            <Plus size={18} />
          </button>
        </span>
      </label>
      <input
        type="range"
        aria-label="Bet size"
        min={rules.minTo}
        max={rules.maxTo}
        step={h.config.smallBlind || 1}
        value={ok ? value : rules.minTo}
        onChange={(e) => setTo(e.target.value)}
      />
      <div className="sizer-actions">
        <button type="button" className="secondary-button" onClick={onCancel}>
          Back
        </button>
        <button type="submit" className="primary-button" disabled={!ok}>
          {value >= rules.maxTo - 1e-9 ? "All-in" : rules.isBet ? "Bet" : "Raise to"} {ok ? money(value) : ""}
        </button>
      </div>
    </form>
  );
}

function ActionButtons({
  h,
  money,
  pick,
  onAct,
  sizing,
  setSizing,
}: {
  h: LiveHand;
  money: (n: number) => string;
  pick: Rec;
  onAct: (kind: "fold" | "check" | "call" | "raise", to?: number) => void;
  sizing: boolean;
  setSizing: (v: boolean) => void;
}) {
  const rules = legal(h);
  if (sizing) return <Sizer h={h} money={money} initial={pick?.kind === "raise" ? pick.to : undefined} onConfirm={(to) => onAct("raise", to)} onCancel={() => setSizing(false)} />;
  const isPick = (k: string) => (pick?.kind === k ? "pick" : "");
  return (
    <div className="act-row">
      <button type="button" className={`act fold ${isPick("fold")}`} onClick={() => onAct("fold")} disabled={rules.canCheck}>
        Fold
      </button>
      {rules.canCheck ? (
        <button type="button" className={`act check ${isPick("check")}`} onClick={() => onAct("check")}>
          Check
        </button>
      ) : (
        <button type="button" className={`act call ${isPick("call")}`} onClick={() => onAct("call")}>
          {rules.toCall >= h.seats[h.toAct ?? 0].stack ? "Call all-in" : "Call"} <small>{money(rules.toCall)}</small>
        </button>
      )}
      <button type="button" className={`act raise ${isPick("raise")}`} onClick={() => setSizing(true)} disabled={!rules.canRaise}>
        {rules.isBet ? "Bet" : "Raise"}
        <small>{rules.canRaise ? `from ${money(rules.minTo)}` : "not possible"}</small>
      </button>
    </div>
  );
}

export function LiveTableView({
  h,
  onLive,
  onUndo,
  canUndo,
  result,
  loading,
  refining,
  error,
  onAssume,
  onNextHand,
  onSettings,
  onQuickEntry,
  onReset,
  onSave,
  hidden,
  onHide,
  notify,
}: {
  h: LiveHand;
  onLive: (h: LiveHand) => void;
  onUndo: () => void;
  canUndo: boolean;
  result: Analysis | null;
  loading: boolean;
  refining: boolean;
  error: string;
  onAssume: (() => void) | null;
  onNextHand: () => void;
  onSettings: () => void;
  onQuickEntry: () => void;
  onReset: () => void;
  onSave: () => void;
  hidden: boolean;
  onHide: (v: boolean) => void;
  notify: (text: string, withUndo?: boolean) => void;
}) {
  const money = makeMoney(h.config.currency);
  const [buyInFor, setBuyInFor] = useState<number | null>(null);
  const [showFor, setShowFor] = useState<number | null>(null);
  const lastHand = useMemo(() => (h.stage === "over" ? summarise(h, h.shown ?? [], h.heroEq) : null), [h]);
  const luckRows = useMemo(() => luckTable([...(h.session ?? []), ...(lastHand ? [lastHand] : [])], h.seats.length), [h.session, lastHand, h.seats.length]);
  const who = (i: number) => (i === heroSeat ? "You" : h.seats[i].name);
  const addBuyIn = (i: number) => {
    onLive(rebuy(h, i));
    notify(`${who(i)} bought in again (+${money(h.config.buyIn)}).`, true);
  };
  const dropBuyIn = (i: number) => {
    onLive(removeBuyIn(h, i));
    notify(`Removed ${i === heroSeat ? "your" : `${who(i)}’s`} last buy-in (−${money(lastBuyIn(h.seats[i], h.config.buyIn))}).`, true);
  };
  const [sizing, setSizing] = useState(false);
  const [boardDraft, setBoardDraft] = useState<Card[]>([]);
  const [seatEdit, setSeatEdit] = useState<number | null>(null);
  const [heroCards, setHeroCards] = useState(false);
  const turnKey = `${h.handNo}-${h.log.length}-${h.stage}-${h.street}`;
  const dockRef = useRef<HTMLElement>(null);
  useEffect(() => {
    setSizing(false);
    setBoardDraft([]);
  }, [turnKey]);
  useEffect(() => {
    // Keep the controls for this turn on screen (phones stack the dock under the table).
    const id = window.setTimeout(() => {
      const target = dockRef.current?.querySelector<HTMLElement>(".act-row, .picker-grid, .winner-grid, .primary-button");
      if (!target || window.innerWidth > 980) return;
      const nav = document.querySelector<HTMLElement>(".mobile-nav");
      const bottomLimit = window.innerHeight - (nav && getComputedStyle(nav).display !== "none" ? nav.offsetHeight : 0) - 12;
      const r = target.getBoundingClientRect();
      if (r.bottom > bottomLimit || r.top < 0) window.scrollBy({ top: r.bottom - bottomLimit, behavior: reduced() ? "auto" : "smooth" });
    }, 120);
    return () => window.clearTimeout(id);
  }, [turnKey, loading]);
  const used = new Set<Card>([...h.hero, ...h.board].filter((c): c is Card => !!c));
  const me = h.seats[heroSeat];
  const heroTurn = h.stage === "betting" && h.toAct === heroSeat;
  const pick = heroTurn && !loading && !error ? recommendation(h, result, money) : null;
  const actor = h.toAct !== null ? h.seats[h.toAct] : null;
  const rules = h.stage === "betting" && h.toAct !== null ? legal(h) : null;
  const heroCardsKnown = h.hero.every(Boolean);
  const visibleBoard = h.board.slice(0, [0, 3, 4, 5][h.street]).filter((c): c is Card => !!c);
  const canPlanStreet = h.street >= 1 && h.street <= 3 && (h.stage === "betting" || h.stage === "deal") && heroCardsKnown && !me.folded && visibleBoard.length === h.street + 2;
  const made = heroCardsKnown ? describeHand(h.hero as Card[], visibleBoard) : "";
  const record = (kind: "fold" | "check" | "call" | "raise", to?: number) => {
    const next = act(h, kind, to);
    // Remember River's win chance at the hero's last decision, for the luck meter.
    if (next !== h && heroTurn && result && !loading) next.heroEq = result.equity;
    onLive(next);
  };
  const contenders = h.seats.flatMap((s, i) => (s.folded ? [] : [i]));
  const runout = h.stage === "deal" && h.seats.filter((s) => !s.folded && s.stack > 0).length <= 1;

  let dock: ReactNode;
  if (h.stage === "betting" && actor && rules) {
    const nextLabel = rules.canCheck ? "checks" : "folds";
    dock = (
      <>
        <div className="dock-head">
          <span className={`dock-avatar ${heroTurn ? "me" : ""}`}>{heroTurn ? "★" : avatarText(actor.name)}</span>
          <div>
            <p className="dock-eyebrow">
              <Term k={positionOf(h, h.toAct!)}>{positionOf(h, h.toAct!)}</Term> · {STREET_NAMES[h.street]} · stack {money(actor.stack)}
            </p>
            <h2>{heroTurn ? "Your turn" : `${actor.name}’s turn`}</h2>
          </div>
        </div>
        {heroTurn && (
          <div className="rec">
            {!heroCardsKnown ? (
              <div className="rec-empty">
                <p>Add your cards to get a recommendation.</p>
                <button type="button" className="primary-button" onClick={() => setHeroCards(true)}>
                  Add my cards
                </button>
              </div>
            ) : loading ? (
              <div className="rec-loading">
                <LoaderCircle className="spin" size={22} /> Reading the table…
              </div>
            ) : error ? (
              <div className="rec-empty">
                <p>{friendlyError(error)}</p>
                {onAssume && (
                  <button type="button" className="secondary-button" onClick={onAssume}>
                    Estimate anyway with a typical range
                  </button>
                )}
              </div>
            ) : pick && result ? (
              <div className="rec-body" key={turnKey}>
                <p className="rec-label">
                  <Sparkles size={13} /> RIVER SUGGESTS
                </p>
                <p className={`rec-action k-${pick.kind}`}>{pick.label}</p>
                {pick.kind === "raise" && pick.to !== undefined && inSB(h, pick.to) && (
                  <p className="rec-sb">
                    = {inSB(h, pick.to)} total · <Term k="smallBlind">SB</Term> {money(h.config.smallBlind)}
                  </p>
                )}
                <div className="rec-meter" style={{ "--eq": `${(result.equity * 100).toFixed(1)}%`, "--req": `${(result.required * 100).toFixed(1)}%` } as CSSProperties}>
                  <span className="rec-fill" />
                  {result.required > 0 && <span className="rec-req" />}
                </div>
                <p className="rec-stats">
                  <span className="rec-eq">
                    <Term k="equity">Win chance</Term> <b>{(result.equity * 100).toFixed(1)}%</b>
                    {result.breakdown.method === "exact" ? (
                      <em className="badge exact"><Term k="exact">EXACT</Term></em>
                    ) : (
                      <em className={`badge ${refining ? "busy" : ""}`}>
                        {refining ? <><LoaderCircle className="spin" size={11} /> refining</> : <>±{(result.breakdown.margin * 100).toFixed(1)}</>}
                      </em>
                    )}
                  </span>
                  {result.required > 0 && (
                    <span>
                      <Term k="potOdds">Need to call</Term> <b>{(result.required * 100).toFixed(0)}%</b>
                    </span>
                  )}
                  {!hidden && <span>{made}</span>}
                </p>
                <p className="rec-reason">{result.reason}</p>
                {result.exploit && <p className="exploit-line">{result.exploit}</p>}
                {!hidden && <HowCalculated h={h} r={result} refining={refining} opponents={h.seats.flatMap((s, i) => (i === heroSeat || s.folded ? [] : [s.name]))} />}
              </div>
            ) : null}
          </div>
        )}
        {heroTurn && pick && result && !error && heroCardsKnown && (hidden ? (
          <button type="button" className="peek" onClick={() => onHide(false)}>
            <Eye size={16} /> Show my cards for tips and the math
          </button>
        ) : <Tips tips={tipsFor(h, result, money)} />)}
        <p className="dock-q">
          {heroTurn ? "What did you do?" : <>What did {actor.name} do?</>}
          {rules.toCall > 0 && (
            <span className="dock-owe">
              <Term k="toCall">to call</Term> {money(rules.toCall)}
            </span>
          )}
        </p>
        <ActionButtons h={h} money={money} pick={pick} onAct={record} sizing={sizing} setSizing={setSizing} />
        {!sizing && (
          <div className="dock-next">
            <button type="button" className="next-btn" onClick={() => onLive(nextDefault(h))}>
              <span>
                Next <ChevronRight size={18} />
              </span>
              <small>
                {heroTurn ? "You" : actor.name} {heroTurn ? nextLabel.replace(/s$/, "") : nextLabel}
              </small>
            </button>
            <span className="next-help">
              <Term k="next">What does Next do?</Term>
            </span>
            {!heroTurn && !me.folded && (
              <button type="button" className="text-button" onClick={() => onLive(foldToHero(h))}>
                <SkipForward size={15} /> {rules.canCheck ? "Skip to my turn (all check)" : "Everyone folds to me"}
              </button>
            )}
          </div>
        )}
        {me.folded && (
          <p className="dock-folded">
            You’re out of this hand. Keep tracking, or{" "}
            <button type="button" className="link" onClick={onNextHand}>
              deal the next hand
            </button>
            .
          </p>
        )}
      </>
    );
  } else if (h.stage === "deal") {
    const need = boardNeeded(h);
    const name = STREET_NAMES[h.street + 1];
    dock = (
      <>
        <p className="dock-eyebrow">{runout ? "EVERYONE’S ALL-IN · RUN IT OUT" : "BETTING ROUND CLOSED"}</p>
        <h2>
          What came on the <Term k={name}>{name}</Term>?
        </h2>
        <p className="dock-sub">Tap the {need === 3 ? "three cards" : "card"} dealt face-up in the middle.</p>
        <CardPicker count={need} value={boardDraft} used={used} onChange={setBoardDraft} onDone={(cards) => onLive(deal(h, cards))} />
      </>
    );
  } else if (h.stage === "showdown") {
    dock = (
      <>
        <p className="dock-eyebrow">
          <Term k="showdown">SHOWDOWN</Term>
        </p>
        <h2>Who won the pot?</h2>
        <p className="dock-sub">
          Optional: tap what each player showed. River then picks the winner and tracks who’s been lucky.
        </p>
        <div className="shown-grid">
          {contenders.map((i) => {
            const cards = i === heroSeat ? (h.hero.every(Boolean) ? (h.hero as Card[]) : null) : h.shown?.[i] ?? null;
            const privateCards = hidden && i === heroSeat;
            return (
              <button type="button" key={i} className={`shown ${cards ? "has" : ""}`} onClick={() => setShowFor(i)} aria-label={`${i === heroSeat ? "My" : `${h.seats[i].name}’s`} cards: ${cards ? privateCards ? "hidden" : cards.join(" ") : "not shown"}. Edit`}>
                <span className="shown-name">{i === heroSeat ? "Me" : h.seats[i].name}</span>
                <span className="shown-cards">
                  {cards ? (privateCards ? <><CardBack small /><CardBack small /></> : cards.map((c) => <span key={c} className="mini-card">{c[0] === "T" ? "10" : c[0]}<i className={"hd".includes(c[1]) ? "red" : ""}>{SYMBOLS[c[1]]}</i></span>)) : <span className="shown-add"><Plus size={14} /> cards</span>}
                </span>
              </button>
            );
          })}
        </div>
        <ShowdownWinners key={JSON.stringify([turnKey, h.hero, h.shown, h.board, contenders])}
          h={h} contenders={contenders} money={money} onAward={winners => onLive(settle(h, winners))} />
      </>
    );
  } else {
    const won = h.seats.flatMap((s, i) => ((h.payouts?.[i] ?? 0) > 0 && (h.payouts![i] > s.invested || h.winners?.includes(i)) ? [i] : []));
    const names = won.map((i) => (i === heroSeat ? "You" : h.seats[i].name));
    dock = (
      <>
        <p className="dock-eyebrow">HAND #{h.handNo} COMPLETE</p>
        <h2 className="win-line">
          <Crown size={26} /> {names.join(" & ") || "Pot awarded"} {names.length === 1 && names[0] !== "You" ? "wins" : "win"}{" "}
          {money(won.reduce((s, i) => s + (h.payouts?.[i] ?? 0), 0))}
        </h2>
        {lastHand && luckLine(lastHand, money) && <p className="luck-line">{luckLine(lastHand, money)}</p>}
        {h.seats.some((s) => s.stack === 0) && (
          <div className="busted">
            <p className="dock-sub">
              Out of chips. Add a <Term k="rebuy">buy-in</Term> of {money(h.config.buyIn)}? (Anyone left at zero buys in again automatically on the next hand.)
            </p>
            <div className="pill-row">
              {h.seats.flatMap((s, i) =>
                s.stack === 0
                  ? [
                      <button type="button" key={s.id} className="pill wide rebuy-pill" onClick={() => addBuyIn(i)}>
                        <Plus size={14} /> {i === heroSeat ? "Me" : s.name}
                      </button>,
                    ]
                  : [],
              )}
            </div>
          </div>
        )}
        <button type="button" className="primary-button full-width big" onClick={onNextHand}>
          Deal next hand <ArrowRight size={18} />
        </button>
        <button type="button" className="text-button" onClick={onSave} disabled={!heroCardsKnown}>
          <Bookmark size={15} /> Save this hand to review
        </button>
      </>
    );
  }

  const streets = [0, 1, 2, 3].filter((st) => h.log.some((a) => a.street === st));
  return (
    <div className="live">
      <Sprites />
      <div className="live-bar">
        <div className="live-title">
          <h1>
            Hand #{h.handNo}
            <span>.</span>
          </h1>
          <p>
            {money(h.config.smallBlind)}/{money(h.config.bigBlind)} · {h.seats.length} players · you’re{" "}
            <Term k={positionOf(h, heroSeat)}>{positionOf(h, heroSeat)}</Term>
          </p>
        </div>
        <div className="live-tools">
          <button type="button" className="tool" onClick={onUndo} disabled={!canUndo} aria-label="Undo last action">
            <Undo2 size={17} /> <span>Undo</span>
          </button>
          <button type="button" className="tool" onClick={() => onHide(!hidden)} aria-pressed={hidden} aria-label={hidden ? "Show my cards" : "Hide my cards"}>
            {hidden ? <Eye size={17} /> : <EyeOff size={17} />} <span>{hidden ? "Show" : "Hide"}</span>
          </button>
          <button type="button" className="tool" onClick={onSettings} aria-label="Table settings">
            <Settings2 size={17} /> <span>Table</span>
          </button>
          <button type="button" className="tool" onClick={onReset} aria-label="Reset to a new table">
            <ListRestart size={17} /> <span>Reset</span>
          </button>
          <button type="button" className="tool" onClick={onQuickEntry} aria-label="Quick spot" title="Quick spot">
            <Zap size={17} /> <span>Quick spot</span>
          </button>
          <button type="button" className="tool strong" onClick={onNextHand}>
            <RotateCcw size={16} /> <span>New hand</span>
          </button>
        </div>
      </div>
      <div className="live-grid">
        <section className="live-felt-area" aria-label="Poker table">
          <Felt h={h} money={money} hidden={hidden} onSeat={(i) => (i === heroSeat ? setHeroCards(true) : setSeatEdit(i))} />
        </section>
        <aside className="dock" aria-live="polite" ref={dockRef}>
          <div className="dock-card" key={turnKey}>
            {dock}
          </div>
          {canPlanStreet && h.street < 3 && (
            <OutsDrawer h={h} result={result} loading={loading} refining={refining} error={error} hidden={hidden} onShow={() => onHide(false)} onAssume={onAssume} />
          )}
          {canPlanStreet && (
            <StreetPlanDrawer h={h} result={result} loading={loading} refining={refining} error={error} hidden={hidden} onShow={() => onHide(false)} onAssume={onAssume} money={money} />
          )}
        </aside>
        <section className="live-hero" aria-label="Your hand">
          <div className={`hero-bar ${hidden ? "is-hidden" : ""}`}>
            <div className="hero-cards">
              {h.hero.map((c, i) =>
                hidden && c ? (
                  <button type="button" key={i} className="card-back-btn" onClick={() => onHide(false)} aria-label="Cards hidden. Tap to show">
                    <CardBack />
                  </button>
                ) : (
                  <span key={`${i}-${c}`} className={c ? "deal-in" : ""} style={{ "--d": `${i * 80}ms` } as CSSProperties}>
                    <PlayingCard card={c} onClick={() => setHeroCards(true)} label={c ? `Your card ${i + 1}. Edit your cards` : "Add your cards"} />
                  </span>
                ),
              )}
            </div>
            <div className="hero-info">
              <p className="dock-eyebrow">
                YOUR <Term k="holeCards">HAND</Term>
              </p>
              <strong>{hidden ? "Hidden" : made || "Tap to add your cards"}</strong>
              <span>
                <Term k="stack">Stack</Term> {money(me.stack)} · {(me.stack / h.config.bigBlind).toFixed(0)} <Term k="bbUnit">BB</Term>
              </span>
              <span className="hero-net">
                <Term k="buyIn">{`${me.buyIns ?? 1} buy-in${(me.buyIns ?? 1) > 1 ? "s" : ""}`}</Term> ·{" "}
                <b className={net(h, heroSeat) >= 0 ? "up" : "down"}>
                  {net(h, heroSeat) >= 0 ? "+" : "−"}
                  {money(Math.abs(net(h, heroSeat)))}
                </b>
              </span>
            </div>
            <div className="hero-actions">
            <button type="button" className="rebuy-btn" onClick={() => setBuyInFor(heroSeat)} aria-label="My buy-ins">
              <Plus size={16} />
              <span>Buy-in</span>
            </button>
            <button type="button" className="hide-toggle" onClick={() => onHide(!hidden)} aria-label={hidden ? "Show my cards" : "Hide my cards"}>
              {hidden ? <Eye size={19} /> : <EyeOff size={19} />}
            </button>
            </div>
          </div>
        </section>
      </div>
      <LuckMeter rows={luckRows} money={money} />
      <details className="hand-log">
        <summary>
          Hand history <span>{h.log.filter((a) => a.kind !== "post").length} actions</span>
        </summary>
        {streets.map((st) => (
          <div key={st} className="log-street">
            <p className="dock-eyebrow">
              {STREET_NAMES[st].toUpperCase()}
              {st > 0 && " · "}
              {st > 0 && h.board.slice(0, [0, 3, 4, 5][st]).filter(Boolean).map((c) => `${c![0] === "T" ? "10" : c![0]}${SYMBOLS[c![1]]}`).join(" ")}
            </p>
            <ol>
              {h.log.map((a, i) => (a.street === st ? <li key={i}>{describe(h, a, money)}</li> : null))}
            </ol>
          </div>
        ))}
      </details>
      {seatEdit !== null && (
        <SeatEditor
          seat={h.seats[seatEdit]}
          label={positionOf(h, seatEdit)}
          buyIn={h.config.buyIn}
          result={net(h, seatEdit)}
          onRebuy={() => {
            addBuyIn(seatEdit);
            setSeatEdit(null);
          }}
          onRemoveBuyIn={canRemoveBuyIn(h, seatEdit) ? () => {
            dropBuyIn(seatEdit);
            setSeatEdit(null);
          } : null}
          money={money}
          onClose={() => setSeatEdit(null)}
          onSave={(patch) => {
            const next = structuredClone(h);
            Object.assign(next.seats[seatEdit], patch);
            onLive(next);
            setSeatEdit(null);
          }}
        />
      )}
      {showFor !== null && (
        <Modal title={showFor === heroSeat ? "Your cards" : `${h.seats[showFor].name} showed…`} eyebrow="SHOWDOWN" onClose={() => setShowFor(null)}>
          <ShownEditor
            initial={showFor === heroSeat ? h.hero.filter((c): c is Card => !!c) : h.shown?.[showFor] ?? []}
            used={new Set<Card>([...h.board.filter((c): c is Card => !!c), ...(showFor === heroSeat ? [] : h.hero.filter((c): c is Card => !!c)), ...(h.shown ?? []).flatMap((x, j) => (j === showFor || !x ? [] : x))])}
            onDone={(cards) => {
              const next = structuredClone(h);
              if (showFor === heroSeat) next.hero = [cards[0] ?? null, cards[1] ?? null];
              else {
                next.shown = next.shown ?? h.seats.map(() => null);
                next.shown[showFor] = cards.length === 2 ? cards : null;
              }
              onLive(next);
              setShowFor(null);
            }}
          />
        </Modal>
      )}
      {buyInFor !== null && (
        <Modal title={buyInFor === heroSeat ? "Your buy-ins" : `${who(buyInFor)}’s buy-ins`} eyebrow="BUY-INS" onClose={() => setBuyInFor(null)}>
          <div className="wizard-body">
            <p className="dock-sub">
              {h.seats[buyInFor].buyIns ?? 1} <Term k="buyIn">buy-in</Term>
              {(h.seats[buyInFor].buyIns ?? 1) > 1 ? "s" : ""} so far ({money(totalBuyIns(h.seats[buyInFor], h.config.buyIn))}), now {money(h.seats[buyInFor].stack)} in chips. Result{" "}
              <b className={net(h, buyInFor) >= 0 ? "up" : "down"}>
                {net(h, buyInFor) >= 0 ? "+" : "−"}
                {money(Math.abs(net(h, buyInFor)))}
              </b>
              .
            </p>
            <div className="modal-actions buyin-actions">
              {canRemoveBuyIn(h, buyInFor) && (
                <button type="button" className="secondary-button" onClick={() => { dropBuyIn(buyInFor); setBuyInFor(null); }}>
                  <Minus size={15} /> Remove last ({money(lastBuyIn(h.seats[buyInFor], h.config.buyIn))})
                </button>
              )}
              <button type="button" className="secondary-button" onClick={() => setBuyInFor(null)}>
                Cancel
              </button>
              <button type="button" className="primary-button" onClick={() => { addBuyIn(buyInFor); setBuyInFor(null); }}>
                <Plus size={15} /> Add {money(h.config.buyIn)}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {heroCards && (
        <Modal title="Your cards" eyebrow="HOLE CARDS" onClose={() => setHeroCards(false)}>
          <HeroCardsEditor
            h={h}
            onDone={(cards) => {
              onLive({ ...structuredClone(h), hero: [cards[0] ?? null, cards[1] ?? null] });
              setHeroCards(false);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function ShowdownWinners({ h, contenders, money, onAward }: {
  h: LiveHand; contenders: number[]; money: (n: number) => string; onAward: (winners: number[]) => void;
}) {
  const [winners, setWinners] = useState(() => winnersFromCards(h, h.seats.map((_, i) =>
    i === heroSeat ? h.hero.filter((c): c is Card => !!c) : h.shown?.[i] ?? null,
  )) ?? []);
  return <>
    <p className="dock-sub">Winner (pick several for a split pot):</p>
    <div className="winner-grid">
      {contenders.map((i) => (
        <button
          type="button"
          key={i}
          className={`pill wide ${winners.includes(i) ? "on" : ""}`}
          aria-pressed={winners.includes(i)}
          onClick={() => setWinners(winners.includes(i) ? winners.filter((w) => w !== i) : [...winners, i])}
        >
          {i === heroSeat ? "Me" : h.seats[i].name}
          <small>{positionOf(h, i)}</small>
        </button>
      ))}
    </div>
    <button type="button" className="primary-button full-width big" disabled={!winners.length} onClick={() => onAward(winners)}>
      {winners.length > 1 ? "Split" : "Award"} {money(pot(h))} <Crown size={16} />
    </button>
  </>;
}

function ShownEditor({ initial, used, onDone }: { initial: Card[]; used: Set<Card>; onDone: (c: Card[]) => void }) {
  const [cards, setCards] = useState<Card[]>(initial);
  return (
    <>
      <CardPicker count={2} value={cards} used={used} onChange={setCards} onDone={onDone} />
      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={() => onDone([])}>
          Didn’t show
        </button>
        <button type="button" className="primary-button" disabled={cards.length !== 2} onClick={() => onDone(cards)}>
          <Check size={16} /> Use these cards
        </button>
      </div>
    </>
  );
}

function LuckMeter({ rows, money }: { rows: LuckRow[]; money: (n: number) => string }) {
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.luck)));
  const luckiest = rows[0];
  const unluckiest = rows[rows.length - 1];
  return (
    <details className="luck">
      <summary>
        Luck meter <span>{rows.reduce((s, r) => s + r.showdowns, 0)} showdown results</span>
      </summary>
      <p className="luck-head">
        {rows.length > 1 && luckiest.luck > 0 && <>Luckiest: <b>{luckiest.name}</b> (+{money(Math.round(luckiest.luck))}). </>}
        {rows.length > 1 && unluckiest.luck < 0 && <>Unluckiest: <b>{unluckiest.name}</b> (−{money(Math.round(-unluckiest.luck))}).</>}
      </p>
      <div className="luck-rows">
        {rows.map((r) => (
          <div className="luck-row" key={r.seat}>
            <span className="luck-name">{r.name}{r.estimated ? "*" : ""}</span>
            <span className="luck-bar">
              <i className={r.luck >= 0 ? "luck-up" : "luck-down"} style={{ width: `${(Math.abs(r.luck) / max) * 50}%` }} />
            </span>
            <b className={r.luck >= 0 ? "up" : "down"}>
              {r.luck >= 0 ? "+" : "−"}
              {money(Math.round(Math.abs(r.luck)))}
            </b>
            <small>
              {r.showdowns} shown · {r.suckouts} lucky win{r.suckouts === 1 ? "" : "s"} · {r.badBeats} bad beat{r.badBeats === 1 ? "" : "s"}
            </small>
          </div>
        ))}
      </div>
      <p className="luck-note">
        Luck = chips actually won − chips expected from each player’s <Term k="equity">win chance</Term> when the last chips went in. Getting your money in ahead and losing counts as bad luck. Hands only count once the cards are known (tap what players showed at showdown).
        {rows.some((r) => r.estimated) && " * includes your own hands estimated against River’s assumed ranges when nobody else showed."}
      </p>
    </details>
  );
}

function HeroCardsEditor({ h, onDone }: { h: LiveHand; onDone: (c: Card[]) => void }) {
  const [cards, setCards] = useState<Card[]>(h.hero.filter((c): c is Card => !!c));
  const used = new Set<Card>(h.board.filter((c): c is Card => !!c));
  return (
    <>
      <CardPicker count={2} value={cards} used={used} onChange={setCards} onDone={onDone} />
      <div className="modal-actions">
        <button type="button" className="primary-button" disabled={cards.length !== 2} onClick={() => onDone(cards)}>
          <Check size={16} /> Use these cards
        </button>
      </div>
    </>
  );
}

function SeatEditor({
  seat,
  label,
  money,
  onClose,
  onSave,
  buyIn,
  result,
  onRebuy,
  onRemoveBuyIn,
}: {
  seat: LiveSeat;
  label: string;
  buyIn: number;
  result: number;
  onRebuy: () => void;
  onRemoveBuyIn: (() => void) | null;
  money: (n: number) => string;
  onClose: () => void;
  onSave: (patch: Partial<LiveSeat>) => void;
}) {
  const [name, setName] = useState(seat.name);
  const [style, setStyle] = useState<Style>(seat.style);
  const [note, setNote] = useState(seat.note ?? "");
  const [stack, setStack] = useState(String(seat.stack));
  return (
    <Modal title={seat.name} eyebrow={`${label} · EDIT SEAT`} onClose={onClose}>
      <form
        className="wizard-body"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ name: name.trim().slice(0, 30) || seat.name, style, note: seatNote(note), stack: Math.max(0, Number(stack) || 0) });
        }}
      >
        <SeatRegulars
          name={name}
          style={style}
          note={note}
          onAssign={(regular) => onSave(regularPatch(regular))}
        >
          <label className="wlabel">
            <span>Name</span>
            <input maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <fieldset className="wfield">
            <legend>
              <Term k="style">Tendency presets</Term>
            </legend>
            <div className="pill-row">
              {TENDENCY_PRESETS.map((st) => (
                <button type="button" key={st} aria-pressed={style === st} className={`pill wide ${style === st ? "on" : ""}`} onClick={() => setStyle(st)}>
                  {st}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="wfield">
            <legend>Other profiles</legend>
            <div className="pill-row">
              {OTHER_STYLES.map((st) => (
                <button type="button" key={st} aria-pressed={style === st} className={`pill wide ${style === st ? "on" : ""}`} onClick={() => setStyle(st)}>
                  {st}
                </button>
              ))}
            </div>
            <p className="wizard-note small" key={style}>
              {STYLE_HINTS[style]}
            </p>
          </fieldset>
          <label className="wlabel wlabel-note">
            <span>Note <small>private · optional</small></span>
            <input maxLength={SEAT_NOTE_LIMIT} value={note} placeholder="Calls down light, overfolds to 3-bets" onChange={(e) => setNote(e.target.value)} />
          </label>
        </SeatRegulars>
        <label className="wlabel">
          <span>
            <Term k="stack">Chips behind</Term> <small>now {money(seat.stack)}</small>
          </span>
          <input type="number" min="0" step="any" inputMode="decimal" value={stack} onChange={(e) => setStack(e.target.value)} />
        </label>
        <div className="rebuy-row">
          <p>
            <Term k="rebuy">Buy-ins</Term>: <b>{seat.buyIns ?? 1}</b> ({money(totalBuyIns(seat, buyIn))}) · result{" "}
            <b className={result >= 0 ? "up" : "down"}>{result >= 0 ? "+" : "−"}{money(Math.abs(result))}</b>
          </p>
          <div className="rebuy-actions">
            <button type="button" className="secondary-button" onClick={onRebuy}>
              <Plus size={15} /> Add a buy-in ({money(buyIn)})
            </button>
            {onRemoveBuyIn && (
              <button type="button" className="text-button" onClick={onRemoveBuyIn}>
                <Minus size={15} /> Remove last buy-in
              </button>
            )}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary-button">
            <Pencil size={15} /> Save seat
          </button>
        </div>
      </form>
    </Modal>
  );
}
