import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BookOpen,
  Check,
  CheckCheck,
  CircleHelp,
  Copy,
  ExternalLink,
  Eye,
  Flag,
  Info,
  Layers3,
  LoaderCircle,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Spade,
  Target,
  Trash2,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  BOARD_COUNT,
  STREETS,
  SYMBOLS,
  cardName,
  localId,
  money,
  formatAmount,
  position,
  tableError,
} from "./types";
import type { Card, PokerSession, SavedHand, TableState } from "./types";
import { handName } from "./evaluator";
import type { Analysis } from "./engine";
import { normalizedTable, potClampNote, updateQuickAmounts } from "./betting";
import { EditorBoundary, Modal, ModalOpener, PlayingCard } from "./components";
import { AdBanner } from "./AdBanner";
import { HandRankingsGuide } from "./HandRankings";
import { PreflopChart } from "./PreflopChart";
import { persist, readHands, readSessions, readTableDraft } from "./storage";
import { changeReplayStreet, loadReplayDraft, restoreSavedDraft, savedReplayContext, updateReplayDraft } from "./replay-draft";
import type { ReplayEdit } from "./replay-draft";
import { SavedHands } from './SavedHands';
import { PackChallenge } from './PackChallenge';
import { readPack } from './pack';
import { pruneSessionLinks } from './journal';
import { DailyTrainer, SharedChallenge, ShareSpot } from "./SpotTrainer";
import { localDay, readSpot } from "./spots";
import { LeakDrillsCard, LeakDrillsPage } from "./LeakDrills";
import {
  LEAK_DRILLS_KEY,
  LEAK_STUDY_DAYS_KEY,
  readLeakDrillProgress,
  readLeakStudyDays,
  recordLeakDrillAnswer,
  writeLeakDrillProgress,
  writeLeakStudyDays,
} from "./leak-drills";
import type { LeakDrillEvaluation, LeakDrillProgressMap } from "./leak-drills";
import type { LeakTarget } from "./leak-finder";
import type { Choice } from "./spots";
import type { ExploitTendency, RangeAction, RangeSpot } from "./preflop";
import { loadRangeHand } from "./preflop-live";
import { recordRangeDecisionIntoLeakProgress } from "./range-trainer";
import { readQuickDrillStats } from "./quick-drill";
import { LiveTableView, SetupWizard } from "./LiveTable";
import { QuickEntry } from "./QuickEntry";
import { heroSeat, legal, persistLive, readLive, toTable, withAssumedRanges } from "./live";
import type { LiveHand } from "./live";

type Page = "table" | "saved" | "learn" | "trainer" | "challenge" | "drills" | "pack";
const CardEditor=lazy(()=>import("./entry").then(module=>({default:module.CardEditor})));
const Setup=lazy(()=>import("./entry").then(module=>({default:module.Setup})));
const PhotoEntry=lazy(()=>import("./entry").then(module=>({default:module.PhotoEntry})));
type Sheet =
  | { type: "cards"; hero: boolean; index: number }
  | { type: "setup"; player?: number; context?: boolean }
  | { type: "scan" }
  | { type: "quick" }
  | { type: "new" }
  | { type: "settings" }
  | { type: "reset" }
  | { type: "fresh" }
  | { type: "method" }
  | { type: "restore"; hand: SavedHand }
  | { type: "spot"; table: TableState }
  | { type: "delete"; id:string }
  | null;
const pageFromURL = (): Page => {
  const params = new URLSearchParams(location.search);
  if (params.get('pack') === '1') return 'pack';
  if (params.get('spot') === '1') return 'challenge';
  return ['table','saved','learn','trainer','drills'].includes(location.hash.slice(1)) ? location.hash.slice(1) as Page : 'table';
};
const percent = (n: number) => `${(n * 100).toFixed(1)}%`;
const clone = <T,>(v: T): T => structuredClone(v);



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

type QuickAmounts = Record<"pot" | "toCall" | "stack", string>;

function QuickContext({table,edits,onApply,onActions,onEdit}:{table:TableState;edits:QuickAmounts | null;onApply:(t:TableState,submitted:boolean)=>void;onActions:()=>void;onEdit:(values:QuickAmounts)=>void}) {
  const values = edits ?? {pot:String(table.pot),toCall:String(table.toCall),stack:String(table.stack)};
  const [clamp,setClamp]=useState<{pot:number;note:string}|null>(null);
  const applyAmounts=(confirmed:boolean)=>{const next=updateQuickAmounts(table,{pot:Number(values.pot),toCall:Number(values.toCall),stack:Number(values.stack),bettingConfirmed:confirmed});const note=potClampNote(Number(values.pot),next);setClamp(note?{pot:next.pot,note}:null);onApply(next,confirmed);};
  return <form className="quick-context" aria-label="Quick hand amounts" onSubmit={e=>{e.preventDefault();applyAmounts(true);}}>
    <div className="quick-fields">{([['Pot, including bets','pot'],['Extra to call','toCall'],['Your stack behind','stack']] as const).map(([label,key])=><label className="field" key={key}><span>{label}</span><input type="number" inputMode="decimal" min="0" max="1000000000" step="0.01" required value={values[key]} onChange={e=>{setClamp(null);onEdit({...values,[key]:e.target.value});}} /></label>)}</div>
    {!edits && clamp?.pot===table.pot && <p className="pot-clamp-note" role="status">{clamp.note}</p>}
    <div className="quick-actions"><button className="primary-button" type="submit">Confirm amounts <Check size={15}/></button><button className="text-button" type="button" onClick={e=>{if(e.currentTarget.form?.reportValidity()){applyAmounts(false);onActions();}}}>Player actions & ranges <ArrowUpRight size={15}/></button></div>
    <p className="help-text" role="status">{edits ? 'Changes not applied. Confirm amounts to update your advice.' : table.bettingConfirmed ? 'Amounts confirmed. Review player actions when the betting changes.' : 'Provisional until amounts and player actions match the hand.'}</p>
  </form>;
}

function Advice({
  table,
  result,
  loading,
  error,
  onMethod,
  onSetup,
  onCards,
  provisional,
  onRetry,
  amountsDirty,
}: {
  table: TableState;
  result: Analysis | null;
  loading: boolean;
  error: string;
  onMethod: () => void;
  onSetup: () => void;
  onCards: () => void;
  provisional: boolean;
  onRetry: () => void;
  amountsDirty: boolean;
}) {
  const ready = !error && result && !loading && !amountsDirty;
  return (
    <aside className="advice-column" id="advice">
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{amountsDirty ? 'Confirm the edited amounts to update your advice.' : loading ? 'Estimating advice' : ready ? `${provisional ? 'Provisional estimate. ' : ''}${result.action}${result.amount ? ` ${money(table,result.amount)}` : ''}. ${result.reason}` : error}</p>
      <section className="advice-panel" tabIndex={-1} aria-label="Table advice">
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
            <h2>{amountsDirty ? "Confirm your amounts." : loading ? "Reading the table…" : "Complete the picture."}</h2>
            <p>
              {amountsDirty ? "Your edits haven’t been applied. Confirm the amounts above to see updated advice." : loading
                ? "Estimating equity against your active opponents."
                : error || "Add your cards to discover your next move."}
            </p>
            {amountsDirty ? <div className="advice-entry"><button className="secondary-button" onClick={() => { const button = document.querySelector<HTMLButtonElement>('.quick-context button[type="submit"]'); button?.focus({preventScroll:true}); button?.scrollIntoView({block:'center'}); }}>Review amounts</button></div> : !loading && <div className="advice-entry"><button className="secondary-button" onClick={onCards}>Edit cards</button><button className="secondary-button" onClick={onSetup}>Betting context</button>{/Analysis|offline|connection/i.test(error) && <button className="secondary-button" onClick={onRetry}>Retry analysis</button>}</div>}
          </div>
        ) : (
          <>
            <div className="recommendation">
              <span className="action-label">{provisional ? 'PROVISIONAL · CONFIRM BETTING CONTEXT' : 'SUGGESTED PLAY'}</span>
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
              {result.exploit && <p className="exploit-line">{result.exploit}</p>}
              {provisional && <p className="range-caveat">This can change when you confirm the pot, call and player actions above.</p>}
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
                  split pots. Range-dependent showdown equity, before any response to your next bet.
                </p>
              </div>
            </div>
            <div className="odds-rows">
              <div>
                <span>
                  <button className="odds-help" onClick={onMethod}>Price to call <CircleHelp size={13} /></button>
                </span>
                <strong>{table.toCall>0 ? percent(result.required) : 'No bet'}</strong>
              </div>
              <div>
                <span>
                  <button className="odds-help" onClick={onMethod}>Showdown call estimate <CircleHelp size={13} /></button>
                </span>
                <strong>
                  {table.toCall>0 ? `${result.callEV >= 0 ? '+' : '−'}${money(table,Math.abs(result.callEV))}` : 'Not applicable'}
                </strong>
              </div>
              {result.raiseEV !== undefined && result.foldEquity !== undefined && result.raiseTo !== undefined && (
                <>
                  <div>
                    <span><button className="odds-help" onClick={onMethod}>Raise-to {money(table, result.raiseTo)} EV <CircleHelp size={13} /></button></span>
                    <strong>{result.raiseEV >= 0 ? "+" : "−"}{money(table, Math.abs(result.raiseEV))}</strong>
                  </div>
                  <div><span>Estimated folds</span><strong>{percent(result.foldEquity)}</strong></div>
                </>
              )}
            </div>
            <p className="range-caveat">{table.toCall>0 ? 'Call estimate assumes no more betting, no rake and the entered ranges. Future action and equity realization can change the real value.' : 'There is no call to evaluate. Equity alone is not the value of a bet.'}</p>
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
function Playbook({
  hands,
  leakProgress,
  onOpenDrills,
  onOpenQuickDrill,
  onRecordRangeDecision,
  onMarkStudyDay,
  onLoadComboToLiveTable,
}: {
  hands: SavedHand[];
  leakProgress: LeakDrillProgressMap;
  onOpenDrills: () => void;
  onOpenQuickDrill: () => void;
  onRecordRangeDecision: (spot: RangeSpot, hand: string, guess: RangeAction) => void;
  onMarkStudyDay: () => void;
  onLoadComboToLiveTable: (hand: string, spot: RangeSpot, tendency: ExploitTendency) => void;
}) {
  const sprintStats = readQuickDrillStats();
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
      <div className="playbook-drill-cards">
        <LeakDrillsCard
          hands={hands}
          progress={leakProgress}
          onOpen={onOpenDrills}
        />
        <button
          type="button"
          className="leak-entry-card"
          onClick={onOpenQuickDrill}
          data-testid="quick-drill-playbook-entry"
        >
          <div className="leak-entry-top">
            <span className="leak-entry-eyebrow">
              <Zap size={15} />
              60-SECOND SPRINT
            </span>
            <ArrowUpRight size={18} className="leak-entry-arrow" />
          </div>
          <h2>Quick Drill Sprint</h2>
          <p>
            Five rapid-fire preflop and postflop spots with instant EV-delta
            feedback and 1x → 3x streak multipliers.
          </p>
          <div className="leak-entry-footer">
            <span className="leak-mastery-pill">
              <Zap size={14} />
              {sprintStats.bestScore > 0
                ? `Best ${sprintStats.bestScore} pts`
                : "60s · 5 hands"}
            </span>
            <span className="leak-entry-cta">Start sprint</span>
          </div>
        </button>
      </div>
      <PreflopChart
        onRecordRangeDecision={onRecordRangeDecision}
        onMarkStudyDay={onMarkStudyDay}
        onLoadComboToLiveTable={onLoadComboToLiveTable}
      />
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
      <HandRankingsGuide />
      <AdBanner placement="playbook" />
    </>
  );
}


export default function App() {
  const [draft, setDraft] = useState(() => {
    const draft = readTableDraft();
    return loadReplayDraft(draft.table, draft.earlierStreets, draft.estimated);
  });
  const [hands, setHands] = useState(readHands);
  const [sessions, setSessions] = useState(readSessions);
  const [leakProgress, setLeakProgress] = useState<LeakDrillProgressMap>(readLeakDrillProgress);
  const [leakStudyDays, setLeakStudyDays] = useState(readLeakStudyDays);
  const [leakStorageError, setLeakStorageError] = useState(false);
  const [drillOrigin, setDrillOrigin] = useState<"learn" | "saved">("learn");
  const [trainerMode, setTrainerMode] = useState<"daily" | "sprint">("daily");
  const [sprintTarget, setSprintTarget] = useState<LeakTarget>();
  const [page, setPageState] = useState<Page>(pageFromURL);
  const [sharedSpot, setSharedSpot] = useState(() => readSpot(location.search));
  const [sharedPack, setSharedPack] = useState(() => readPack(location.search));
  const [openRematch, setOpenRematch] = useState(false);
  const [sheet, setSheetState] = useState<Sheet>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const quickTrigger = useRef<HTMLButtonElement>(null);
  const [amountEdits, setAmountEdits] = useState<{ table: TableState; values: QuickAmounts } | null>(null);
  const [analysisEpoch,setAnalysisEpoch]=useState(0);
  const [result, setResult] = useState<Analysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [refining, setRefining] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [toast, setToastNotice] = useState<{ message: string; undo?: "live" | (() => void) } | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [live, setLive] = useState<LiveHand | null>(readLive);
  const [undoStack, setUndoStack] = useState<LiveHand[]>([]);
  const [reviewing, setReviewing] = useState(() => !live || readTableDraft().reviewing === true);
  // Hole cards start face-down so nobody at the table can read the screen.
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem("river.web.hide") !== "0"; } catch { return true; } });
  const [assume, setAssume] = useState(false);
  const liveMode = !!live && !reviewing;
  const raiseAllowed = !liveMode || legal(live, heroSeat).canRaise;
  const table = useMemo(() => live && !reviewing ? normalizedTable(toTable(live)) : draft.table, [live, reviewing, draft.table]);
  const pendingAmounts = amountEdits?.table === table ? amountEdits.values : null;
  const contextDirty = pendingAmounts !== null;
  const confirmHand=sheet?.type==='restore' ? sheet.hand : null;
  const deleteHand=sheet?.type==='delete' ? sheet.id : null;
  const setConfirmHand=(hand:SavedHand|null)=>setSheet(hand ? {type:'restore',hand} : null);
  const setDeleteHand=(id:string|null)=>setSheet(id ? {type:'delete',id} : null);
  const requestId = useRef(0);
  const sheetOpener = useRef<HTMLElement | null>(null);
  const error = tableError(table);
  const provisional = !table.bettingConfirmed || contextDirty;
  const setToast = (message: string, undo?: "live" | (() => void)) => setToastNotice(message ? { message, undo } : null);
  const setPage = (next:Page, rematch = false) => {
    const search = next === 'challenge' || next === 'pack' ? location.search : '';
    const url = `${location.pathname}${search}#${next}`;
    if(sheet) history.replaceState({},'',url);
    else if (next!==page) history.pushState({},'',url);
    setPageState(next);setOpenRematch(rematch);setSheetState(null);setQuickOpen(false);window.scrollTo({top:0});
    setSprintTarget(undefined);
  };
  const setSheet = (next:Sheet) => {
    if(next) {
      if (!sheet && document.activeElement instanceof HTMLElement) sheetOpener.current = document.activeElement;
      history.pushState({riverSheet:next},'');setSheetState(next);
    }
    else if(history.state?.riverSheet) history.back();
    else setSheetState(null);
  };
  const applyQuickSpot = (spot: TableState) => {
    setDraft(restoreSavedDraft({ table: spot }));
    setAmountEdits(null);
    setQuickOpen(false);
    setReviewing(true);
    if (sheet?.type === "quick") setSheet(null);
    else quickTrigger.current?.focus();
    setToast("Quick spot loaded.", liveMode ? undefined : () => {
      setDraft(draft);
      setAmountEdits(pendingAmounts ? { table: draft.table, values: pendingAmounts } : null);
      setReviewing(reviewing);
      setToast("Previous review restored.");
    });
  };
  useEffect(()=>{
    history.replaceState({},'',`#${pageFromURL()}`);
    const pop=()=>{setPageState(pageFromURL());setSharedSpot(readSpot(location.search));setSharedPack(readPack(location.search));setOpenRematch(false);setSheetState(history.state?.riverSheet || null);setSprintTarget(undefined);};
    const online=()=>setAnalysisEpoch(n=>n+1);
    window.addEventListener('popstate',pop);window.addEventListener('online',online);
    return ()=>{window.removeEventListener('popstate',pop);window.removeEventListener('online',online);};
  },[]);
  useEffect(() => {
    if (!persist("table", { ...draft.table, earlierStreets: draft.earlierStreets, estimated: draft.estimated, reviewing })) setStorageError(true);
  }, [draft, reviewing]);
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === "river.web.hands.v1" || e.key === null) setHands(readHands());
      if (e.key === "river.web.sessions.v1" || e.key === null) setSessions(readSessions());
      if (e.key === LEAK_DRILLS_KEY || e.key === null) setLeakProgress(readLeakDrillProgress());
      if (e.key === LEAK_STUDY_DAYS_KEY || e.key === null) setLeakStudyDays(readLeakStudyDays());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const markStudyDay = () => {
    const day = localDay();
    setLeakStudyDays((prev) => {
      if (prev.has(day)) return prev;
      const days = new Set([...readLeakStudyDays(), ...prev, day]);
      if (!writeLeakStudyDays(days)) setLeakStorageError(true);
      return days;
    });
  };
  const updateLeakProgress = (next: LeakDrillProgressMap) => {
    if (next === leakProgress) return;
    setLeakProgress(next);
    if (!writeLeakDrillProgress(next)) setLeakStorageError(true);
    markStudyDay();
  };
  const recordSprintAnswer = (
    spotId: string,
    action: Choice,
    evaluation: LeakDrillEvaluation,
  ) => {
    setLeakProgress((prev) => {
      const next = recordLeakDrillAnswer(prev, spotId, action, evaluation);
      if (!writeLeakDrillProgress(next)) setLeakStorageError(true);
      return next;
    });
  };
  const recordRangeDecision = (
    spot: RangeSpot,
    hand: string,
    guess: RangeAction,
  ) => {
    setLeakProgress((prev) => {
      const next = recordRangeDecisionIntoLeakProgress(prev, spot, hand, guess);
      if (!writeLeakDrillProgress(next)) setLeakStorageError(true);
      return next;
    });
  };
  const openDrills = (origin: "learn" | "saved") => {
    setDrillOrigin(origin);
    setPage("drills");
  };
  const changeHands = (edit: (latest: SavedHand[]) => SavedHand[]) => {
    const next = edit(readHands(hands));
    if (!persist("hands", next)) { setStorageError(true); return false; }
    setHands(next);
    return true;
  };
  const changeSessions = (edit: (latest: PokerSession[]) => PokerSession[]) => {
    const next = pruneSessionLinks(edit(readSessions(sessions)), readHands(hands));
    if (!persist('sessions', next)) { setStorageError(true); return false; }
    setSessions(next);
    return true;
  };
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToastNotice(null), 3500);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    const id = ++requestId.current;
    setResult(null);
    setAnalysisError("");
    if (error || page !== 'table') {
      setLoading(false); setRefining(false);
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
      setRefining(!data.final);
      if (data.result) setResult(data.result);
      else setAnalysisError(data.error || "Try updating the table again.");
    };
    worker.onerror = () => {
      setLoading(false); setRefining(false);
      setAnalysisError(
        "Analysis is unavailable. Reconnect if offline, then retry; your hand is still here.",
      );
    };
    setRefining(false);
    const assumeTendencyRange = liveMode && assume;
    worker.postMessage({ id, table: assumeTendencyRange ? withAssumedRanges(table) : table, precise: liveMode, raiseAllowed, assumeTendencyRange });
    return () => worker.terminate();
  }, [table, error, analysisEpoch, page, assume, liveMode, raiseAllowed]);
  const changeLive = (next: LiveHand, record = true) => {
    if (live && record && next !== live) setUndoStack(stack => [...stack.slice(-80), live]);
    if (!live || next.handNo !== live.handNo || next.street !== live.street) setAssume(false);
    if (!live || next.handNo !== live.handNo) hide(true);
    setLive(next);
    if (!persistLive(next)) setStorageError(true);
    setAmountEdits(null);
    setReviewing(false);
  };
  const undo = () => {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    setUndoStack(stack => stack.slice(0, -1));
    changeLive(previous, false);
    setToast("Undone.");
  };
  const hide = (v: boolean) => { setHidden(v); try { localStorage.setItem("river.web.hide", v ? "1" : "0"); } catch { /* private mode */ } };
  const loadComboToLiveTable = (hand: string, spot: RangeSpot, tendency: ExploitTendency) => {
    changeLive(loadRangeHand(hand, spot, tendency, live?.session));
    setAssume(false);
    if (!live) hide(false);
    setPage("table");
    setToast(`${hand} loaded into Live Table.`, live ? "live" : undefined);
  };
  const askedSetup = useRef(false);
  useEffect(() => {
    // First visit, or no live table yet: ask how the table looks right away.
    if (askedSetup.current) return;
    askedSetup.current = true;
    if (!readLive() && pageFromURL() === "table" && readTableDraft().table.example) setSheet({ type: "new" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const update = (t: TableState, operation: ReplayEdit, callEdited?: boolean) =>
    setDraft(draft => updateReplayDraft(draft, t, operation, callEdited));
  const openSpotAdvisor = (t: TableState) => {
    setSheet({ type: 'spot', table: t });
  };
  const changeStreet = (street: number) => {
    if (street === table.street) return;
    setDraft(draft => changeReplayStreet(draft, street));
    setToast("Street changed. Review the pot, remaining stacks, and wagers.");
  };
  const openCards = (hero: boolean, index: number) =>
    setSheet({ type: "cards", hero, index });
  const save = () => {
    const foldOutWin = liveMode && live.stage === "over" && live.winners?.includes(0);
    if (foldOutWin ? tableError(table, false) : error) {
      setToast("Complete your cards before saving this hand.");
      return;
    }
    if (readHands(hands).length >= 100) {
      setToast("Your library is full (100 hands). Delete a hand before saving another; no hands were removed.");
      return;
    }
    const saved = changeHands((h) =>
      [
        {
          id: localId(),
          date: new Date().toISOString(),
          table: clone(table),
          ...clone(savedReplayContext(liveMode ? restoreSavedDraft({ table }) : draft)),
          note: "",
          tags: [],
          advice: result && !error && !loading && !provisional ? { action: result.action, amount: result.amount, reason: result.reason } : undefined,
        },
        ...h,
      ],
    );
    setToast(saved ? "Hand saved. Find it in your library." : "Hand could not be saved. Check browser storage.");
  };
  const cards = table.hero.filter((c): c is Card => !!c);
  return (
    <ModalOpener.Provider value={sheetOpener.current}>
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
              aria-current={page==='table' ? 'page' : undefined}
              onClick={() => setPage("table")}
            >
              <Spade size={15} /> The table
            </button>
            <button className={page === 'trainer' ? 'active' : ''} aria-current={page === 'trainer' ? 'page' : undefined} onClick={() => setPage('trainer')}><Target size={15} /> Daily trainer</button>
            <button
              className={page === "saved" ? "active" : ""}
              aria-current={page==='saved' ? 'page' : undefined}
              onClick={() => setPage("saved")}
            >
              <Bookmark size={15} /> Saved hands{" "}
              <span className="nav-count">{hands.length}</span>
            </button>
            <button
              className={page === "learn" ? "active" : ""}
              aria-current={page==='learn' ? 'page' : undefined}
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
        {page === "table" && liveMode && live ? (
          <LiveTableView
            h={live}
            onLive={changeLive}
            onUndo={undo}
            canUndo={undoStack.length > 0}
            result={result}
            loading={loading}
            refining={refining}
            error={error || analysisError}
            onAssume={!assume && /range needed|explicit ranges/i.test(analysisError) ? () => setAssume(true) : null}
            onNextHand={() => setSheet({ type: "new" })}
            onSettings={() => setSheet({ type: "settings" })}
            onQuickEntry={() => setSheet({ type: "quick" })}
            onReset={() => setSheet({ type: "reset" })}
            onSave={save}
            hidden={hidden}
            onHide={hide}
            notify={(text, withUndo = false) => setToast(text, withUndo ? "live" : undefined)}
          />
        ) : page === "table" ? (
          <>
            <div className="review-banner">
              <p>{live ? <><strong>Reviewing a hand.</strong> Your live table is still here.</> : <><strong>Track a real hand turn by turn.</strong> River asks what happened and suggests your move.</>}</p>
              <button className="primary-button" onClick={() => { if (live) { setReviewing(false); setQuickOpen(false); } else setSheet({ type: "new" }); }}>
                {live ? "Back to live table" : "Start a live hand"} <ArrowRight size={16} />
              </button>
            </div>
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
                <button ref={quickTrigger} className="secondary-button" aria-expanded={quickOpen} onClick={() => setQuickOpen(open => !open)}><Zap size={16}/>Quick entry</button>
                <button className="secondary-button entry-cards" onClick={()=>openCards(true,0)}><Spade size={16}/>Cards</button>
                <button className="secondary-button new-hand-button" onClick={()=>setSheet({type:'new'})}><RotateCcw size={15}/>New hand</button>
                <button
                  className="secondary-button scan-button"
                  onClick={() => setSheet({ type: "scan" })}
                >
                  <ScanLine size={17} /> Scan table
                </button>
                <button
                  className="primary-button setup-button"
                  aria-label="Table setup"
                  onClick={() => setSheet({ type: "setup" })}
                >
                  <SlidersHorizontal size={16} />
                  <span>Table setup</span>
                </button>
              </div>
            </div>
            {quickOpen && <QuickEntry table={table} onApply={applyQuickSpot} onClose={() => { setQuickOpen(false); quickTrigger.current?.focus(); }} />}
            <div className="mobile-advice-summary" role="status">
              <div><small>{provisional ? 'Provisional · confirm amounts' : table.example ? 'Example hand' : 'Suggested play'}</small><strong>{contextDirty ? 'Confirm edited amounts' : error ? 'Add your cards' : loading ? 'Estimating…' : result ? `${result.action}${result.amount ? ` ${money(table,result.amount)}` : ''}` : 'Review betting context'}</strong></div>
              <a href="#advice" onClick={e=>{e.preventDefault();const advice=document.querySelector<HTMLElement>('.advice-panel');advice?.focus({preventScroll:true});document.getElementById('advice')?.scrollIntoView({behavior:'smooth'});}}>See advice <ArrowRight size={16}/></a>
              <button onClick={()=>setSheet({type:'new'})}>New hand</button>
            </div>
            <QuickContext table={table} edits={pendingAmounts} onApply={(t, submitted) => {
              update(t, submitted ? "confirm" : "open-actions");
              if (submitted) setAmountEdits(null);
            }} onActions={()=>setSheet({type:'setup',context:true})} onEdit={values => setAmountEdits({ table, values })}/>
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
                      YOUR HAND <span>· {position(table)} {{LJ:'(lojack)',HJ:'(hijack)',CO:'(cutoff)',BTN:'(button)',SB:'(small blind)',BB:'(big blind)'}[position(table)]}</span>
                    </p>
                    <h3>
                      {cards.length === 2
                        ? handName([
                            ...cards,
                            ...table.board.slice(0,BOARD_COUNT[table.street]).filter((c): c is Card => !!c),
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
                      <strong title={money(table,Number(value))} aria-label={money(table,Number(value))}>{Number(value)>=1e6 ? formatAmount(table.currency,Number(value),true) : money(table,Number(value))}</strong>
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
                <ShareSpot table={table}/>
              </section>
              <Advice
                table={table}
                result={result}
                loading={loading}
                error={error || analysisError}
                onMethod={() => setSheet({ type: "method" })}
                onSetup={()=>setSheet({type:'setup',context:true})}
                onCards={()=>openCards(true,0)}
                onRetry={()=>setAnalysisEpoch(n=>n+1)}
                provisional={provisional}
                amountsDirty={contextDirty}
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
        ) : page === 'trainer' ? (
          <DailyTrainer
            onAdvisor={openSpotAdvisor}
            studyDays={leakStudyDays}
            initialMode={trainerMode}
            sprintTarget={sprintTarget}
            onModeChange={(mode) => {
              setTrainerMode(mode);
              if (mode !== "sprint") setSprintTarget(undefined);
            }}
            onRecordSprintAnswer={recordSprintAnswer}
            onSprintComplete={markStudyDay}
          />
        ) : page === 'drills' ? (
          <LeakDrillsPage
            hands={hands}
            progress={leakProgress}
            onProgress={updateLeakProgress}
            storageError={leakStorageError}
            backLabel={drillOrigin === "saved" ? "Back to Saved hands" : "Back to Playbook"}
            onBack={() => setPage(drillOrigin)}
          />
        ) : page === 'pack' && sharedPack ? (
          <PackChallenge key={location.search} pack={sharedPack} onRematch={() => setPage('saved', true)} onTrain={() => setPage('trainer')} />
        ) : page === 'challenge' && sharedSpot ? <SharedChallenge key={location.search} spot={sharedSpot} onAdvisor={openSpotAdvisor} onTrain={() => setPage('trainer')}/> : page === "saved" ? (
          <SavedHands
            hands={hands}
            sessions={sessions}
            currency={table.currency}
            initialOpenPack={openRematch}
            leakProgress={leakProgress}
            leakStudyDays={leakStudyDays}
            onOpenDrills={() => openDrills("saved")}
            onDrillLeak={(target) => {
              setPage("trainer");
              setTrainerMode("sprint");
              setSprintTarget(target);
            }}
            goTable={() => setPage("table")}
            onRestore={setConfirmHand}
            onDelete={setDeleteHand}
            onNote={(id, note) =>
              changeHands((h) => h.map((x) => (x.id === id ? { ...x, note } : x)))
            }
            onReview={(id, patch) => changeHands(h => h.map(x => x.id === id ? {
              ...x,
              ...patch,
              reviewedAt: patch.actualAction && !x.actualAction ? new Date().toISOString() : x.reviewedAt,
            } : x))}
            onSession={session => changeSessions(s => [session, ...s.filter(x => x.id !== session.id)])}
            onDeleteSession={id => changeSessions(s => s.filter(x => x.id !== id))}
          />
        ) : (
          <Playbook
            hands={hands}
            leakProgress={leakProgress}
            onOpenDrills={() => openDrills("learn")}
            onOpenQuickDrill={() => {
              setTrainerMode("sprint");
              setPage("trainer");
            }}
            onRecordRangeDecision={recordRangeDecision}
            onMarkStudyDay={markStudyDay}
            onLoadComboToLiveTable={loadComboToLiveTable}
          />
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
          aria-current={page==='table' ? 'page' : undefined}
          className={page === "table" ? "active" : ""}
          onClick={() => setPage("table")}
        >
          <Spade size={21} />
          Table
        </button>
        <button className={page === 'trainer' ? 'active' : ''} aria-current={page === 'trainer' ? 'page' : undefined} onClick={() => setPage('trainer')}><Target size={21}/>Daily trainer</button>
        <button
          className={page === "saved" ? "active" : ""}
          aria-current={page==='saved' ? 'page' : undefined}
          onClick={() => setPage("saved")}
        >
          <Bookmark size={21} />
          Saved hands
        </button>
        <button
          className={page === "learn" ? "active" : ""}
          aria-current={page==='learn' ? 'page' : undefined}
          onClick={() => setPage("learn")}
        >
          <BookOpen size={21} />
          Playbook
        </button>
      </nav>
      {toast && (
        <div className="toast" role="status">
          <CheckCheck size={18} />
          {toast.message}
          {toast.undo && <button className="toast-undo" onClick={() => {
            setToast("");
            if (toast.undo === "live") undo();
            else toast.undo?.();
          }}>Undo</button>}
          <button
            onClick={() => setToast("")}
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}
      <EditorBoundary key={sheet?.type || 'closed'} onClose={()=>setSheet(null)}><Suspense fallback={<Modal title="Opening hand editor…" onClose={()=>setSheet(null)}><p className="muted">Your table is kept while the editor loads.</p></Modal>}>
      {sheet?.type === "cards" && (
        <CardEditor
          table={table}
          initialHero={sheet.hero}
          initialIndex={sheet.index}
          onApply={t => update(t, "cards")}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.type === "setup" && (
        <Setup
          table={table}
          player={sheet.player}
          context={sheet.context}
          onApply={(t, callEdited) => update(t, "setup", callEdited)}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.type === "scan" && (
        <PhotoEntry
          table={table}
          onApply={(t) => {
            setDraft(restoreSavedDraft({ table: t, streetConfirmed: !!t.bettingConfirmed }));
            setReviewing(true);
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet?.type === "quick" && (
        <Modal title="Quick hand entry" onClose={() => setSheet(null)} wide>
          <QuickEntry table={table} onApply={applyQuickSpot} />
        </Modal>
      )}
      {sheet?.type === "reset" && live && (
        <Modal title="Start a fresh table?" eyebrow="RESET" onClose={() => setSheet(null)}>
          <p className="muted reset-copy">
            This clears every player’s name, style and chips, all buy-ins and the luck meter, and starts again from hand #1.
            You’ll keep <b>{live.seats.length} players</b> and the {live.config.smallBlind}/{live.config.bigBlind} blinds, and can change anything in the next step.
            Saved hands are not affected.
          </p>
          <div className="modal-actions">
            <button className="secondary-button" onClick={() => setSheet(null)}>Keep this table</button>
            <button className="primary-button danger" onClick={() => setSheet({ type: "fresh" })}>
              Reset table <ArrowRight size={16} />
            </button>
          </div>
        </Modal>
      )}
      {(sheet?.type === "new" || sheet?.type === "settings" || sheet?.type === "fresh") && (
        <SetupWizard
          live={live}
          mode={sheet.type === "fresh" ? "reset" : sheet.type === "settings" ? (live ? "settings" : "new") : live ? "next" : "new"}
          onClose={() => setSheet(null)}
          onStart={(h) => {
            const fresh = sheet.type === "fresh";
            changeLive(h);
            setPage("table");
            if (fresh) setToast("Fresh table. Everyone starts with a new stack.", "live");
            else setToast(h.handNo === 1 ? "Table set. Shuffle up and deal." : `Hand #${h.handNo}. The button moved one seat.`);
          }}
        />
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
              The price to call is your extra call ÷ (contestable pot + call), after capping your all-in and removing uncalled chips. You need at least this much equity to break even at showdown. The showdown call estimate (Call EV) is equity × (contestable pot + call) − call. It assumes no further betting or rake; it is not your real profit from a call on earlier streets.
            </p>
            <p>
              Postflop raise EV blends winning the pot now if everyone folds with a showdown if all active opponents continue. Estimated folds depend on the street, raise size and active opponents’ tendencies. The estimate discounts equity slightly when called and assumes no further betting.
            </p>
            <p>
              GTO means game-theory optimal: a balanced strategy designed not to be exploited. River is not a GTO solver. Bet and raise sizes use a value-oriented heuristic with legal minimums and effective stacks.
            </p>
            <h3>What this doesn’t know.</h3>
            <p>
              Full betting sequences, exact fold equity, rake, side pots,
              exact equity realization, and tournament ICM are not modeled. Opponent stacks cap legal sizing. A multiway all-in with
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
      </Suspense></EditorBoundary>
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
                setDraft(restoreSavedDraft(clone(confirmHand)));
                setReviewing(true);
                setPage("table");
                setToast("Saved hand restored.");
              }}
            >
              Restore hand <Copy size={16} />
            </button>
          </div>
        </Modal>
      )}
      {sheet?.type === 'spot' && <Modal title="Open this spot at the table?" onClose={() => setSheet(null)}>
        <p className="muted">This replaces your current table. Save any hand you want to keep before continuing. Your saved library is unchanged.</p>
        <div className="modal-actions"><button className="secondary-button" onClick={() => setSheet(null)}>Keep current table</button><button className="primary-button" onClick={() => {
          setDraft(restoreSavedDraft({ table: clone(sheet.table) })); setAmountEdits(null); setReviewing(true); setPage('table');
          setToast('Shared spot loaded. Review the opponent assumptions in betting context.');
        }}>Open spot <ArrowUpRight size={16}/></button></div>
      </Modal>}
      {deleteHand && (
        <Modal title="Let this hand go?" onClose={() => setDeleteHand(null)}>
          <p className="muted">
            The hand, its tags, study note, and session links will be removed. Your sessions and P&amp;L are kept.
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
                if (changeHands((h) => h.filter((x) => x.id !== deleteHand))) {
                  changeSessions(s => s.map(x => ({ ...x, handIDs: x.handIDs.filter(id => id !== deleteHand) })));
                  setDeleteHand(null);
                  setToast("Hand removed from your library and session links.");
                }
              }}
            >
              Delete hand <Trash2 size={16} />
            </button>
          </div>
        </Modal>
      )}
    </ModalOpener.Provider>
  );
}
