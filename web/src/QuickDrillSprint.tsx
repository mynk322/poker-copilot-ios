import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Coins,
  Flame,
  LoaderCircle,
  RotateCcw,
  Spade,
  Timer,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { PlayingCard } from "./components";
import { AdBanner } from "./AdBanner";
import {
  drillActionAvailable,
  drillActionTitle,
  drillHeroPositionPhrase,
  drillSpotLabels,
  formatSignedBB,
} from "./leak-drills";
import type { LeakDrillEvaluation, LeakDrillSpot } from "./leak-drills";
import type { LeakTarget } from "./leak-finder";
import {
  QUICK_DRILL_DURATION_SEC,
  QUICK_DRILL_HAND_COUNT,
  buildQuickDrillSprint,
  buildTargetedQuickDrillSprint,
  readQuickDrillStats,
  recordQuickDrillSprint,
  scoreSprintHand,
  sprintVerdict,
  streakMultiplier,
  summarizeSprint,
  writeQuickDrillStats,
} from "./quick-drill";
import type { QuickDrillStats, SprintHandResult, SprintSummary } from "./quick-drill";
import type { Choice } from "./spots";
import { BOARD_COUNT } from "./types";

const ACTIONS: readonly Choice[] = ["Fold", "Call", "Raise"];

type Phase = "ready" | "active" | "summary";

function useSprintPrefetch(spots: LeakDrillSpot[], runId: number) {
  const [state, setState] = useState<{
    runId: number;
    evals: Record<number, LeakDrillEvaluation>;
    errors: Record<number, string>;
  }>({ runId, evals: {}, errors: {} });

  useEffect(() => {
    setState({ runId, evals: {}, errors: {} });
    let worker: Worker | undefined;
    try {
      worker = new Worker(new URL("./quick-drill.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({
        data,
      }: MessageEvent<{
        runId: number;
        index: number;
        evaluation?: LeakDrillEvaluation;
        error?: string;
      }>) => {
        if (data.runId !== runId) return;
        if (data.evaluation) {
          setState((prev) =>
            prev.runId === runId
              ? { ...prev, evals: { ...prev.evals, [data.index]: data.evaluation! } }
              : { runId, evals: { [data.index]: data.evaluation! }, errors: {} },
          );
        } else if (data.error) {
          setState((prev) =>
            prev.runId === runId
              ? { ...prev, errors: { ...prev.errors, [data.index]: data.error! } }
              : { runId, evals: {}, errors: { [data.index]: data.error! } },
          );
        }
      };
      worker.onerror = () => {
        setState((prev) =>
          prev.runId === runId
            ? { ...prev, errors: { ...prev.errors, 0: "Could not evaluate sprint spots." } }
            : { runId, evals: {}, errors: { 0: "Could not evaluate sprint spots." } },
        );
      };
      worker.postMessage({ runId, spots });
    } catch {
      setState({ runId, evals: {}, errors: { 0: "Could not start sprint worker." } });
    }
    return () => worker?.terminate();
  }, [spots, runId]);

  const isCurrent = state.runId === runId;
  return {
    evals: isCurrent ? state.evals : {},
    errors: isCurrent ? state.errors : {},
  };
}

export function QuickDrillSprint({
  target,
  onRecordAnswer,
  onSprintComplete,
  onBackToDaily,
}: {
  target?: LeakTarget;
  onRecordAnswer: (
    spotId: string,
    action: Choice,
    evaluation: LeakDrillEvaluation,
  ) => void;
  onSprintComplete: (summary: SprintSummary) => void;
  onBackToDaily: () => void;
}) {
  const [runId, setRunId] = useState(1);
  const [seed, setSeed] = useState(() => Date.now());
  const spots = useMemo(() => target ? buildTargetedQuickDrillSprint(target, seed) : buildQuickDrillSprint(seed), [target, seed]);
  const { evals, errors } = useSprintPrefetch(spots, runId);

  const [phase, setPhase] = useState<Phase>(target ? "active" : "ready");
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<SprintHandResult[]>([]);
  const [currentResult, setCurrentResult] = useState<SprintHandResult | null>(null);
  const [streak, setStreak] = useState(0);
  const [timeLeftMs, setTimeLeftMs] = useState(QUICK_DRILL_DURATION_SEC * 1000);
  const [summary, setSummary] = useState<SprintSummary | null>(null);
  const [stats, setStats] = useState<QuickDrillStats>(readQuickDrillStats);
  const [storageWarning, setStorageWarning] = useState(false);

  const startedAtRef = useRef<number | null>(null);
  const completedElapsedRef = useRef<number | null>(null);
  const finishedRef = useRef(false);
  const resultsRef = useRef<SprintHandResult[]>([]);
  const sprintRegion = useRef<HTMLElement>(null);
  resultsRef.current = results;

  const currentSpot = spots[index];
  const currentEval = evals[index];
  const readyCount = Object.keys(evals).length;
  useEffect(() => {
    if (target) sprintRegion.current?.focus();
  }, [target]);

  const finishSprint = useCallback(
    (finalResults: SprintHandResult[], elapsedSec: number) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      const sprintSummary = summarizeSprint(
        finalResults,
        elapsedSec,
        QUICK_DRILL_DURATION_SEC,
      );
      setSummary(sprintSummary);
      setPhase("summary");
      if (finalResults.length > 0) {
        const nextStats = recordQuickDrillSprint(readQuickDrillStats(), sprintSummary);
        setStats(nextStats);
        if (!writeQuickDrillStats(nextStats)) setStorageWarning(true);
        onSprintComplete(sprintSummary);
      }
    },
    [onSprintComplete],
  );

  // Start / tick the 60s countdown clock once active & Spot 0 is ready
  useEffect(() => {
    if (phase !== "active") return;
    if (results.length >= QUICK_DRILL_HAND_COUNT) return;
    if (!evals[0]) return;
    if (startedAtRef.current === null) {
      startedAtRef.current = performance.now();
    }
    const tick = () => {
      if (
        startedAtRef.current === null ||
        finishedRef.current ||
        completedElapsedRef.current !== null
      ) {
        return;
      }
      const elapsedMs = performance.now() - startedAtRef.current;
      const remaining = Math.max(0, QUICK_DRILL_DURATION_SEC * 1000 - elapsedMs);
      setTimeLeftMs(remaining);
      if (remaining <= 0) {
        finishSprint(resultsRef.current, QUICK_DRILL_DURATION_SEC);
      }
    };
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [phase, evals, results.length, finishSprint]);

  const startSprint = () => {
    finishedRef.current = false;
    completedElapsedRef.current = null;
    startedAtRef.current = evals[0] ? performance.now() : null;
    setIndex(0);
    setResults([]);
    setCurrentResult(null);
    setStreak(0);
    setTimeLeftMs(QUICK_DRILL_DURATION_SEC * 1000);
    setSummary(null);
    setPhase("active");
  };

  const restartNewSprint = () => {
    finishedRef.current = false;
    completedElapsedRef.current = null;
    startedAtRef.current = null;
    setSeed((s) => s + 9973);
    setRunId((id) => id + 1);
    setIndex(0);
    setResults([]);
    setCurrentResult(null);
    setStreak(0);
    setTimeLeftMs(QUICK_DRILL_DURATION_SEC * 1000);
    setSummary(null);
    setPhase("active");
  };

  const handleTap = useCallback(
    (action: Choice) => {
      if (
        phase !== "active" ||
        !currentSpot ||
        !currentEval ||
        currentResult ||
        !drillActionAvailable(currentSpot.table, action)
      ) {
        return;
      }
      const handResult = scoreSprintHand(
        currentSpot.id,
        currentEval,
        action,
        streak,
      );
      const nextResults = [...results, handResult];
      if (
        nextResults.length >= QUICK_DRILL_HAND_COUNT &&
        startedAtRef.current !== null &&
        completedElapsedRef.current === null
      ) {
        const elapsedMs = Math.min(
          QUICK_DRILL_DURATION_SEC * 1000,
          Math.max(0, performance.now() - startedAtRef.current),
        );
        completedElapsedRef.current = elapsedMs / 1000;
        setTimeLeftMs(Math.max(0, QUICK_DRILL_DURATION_SEC * 1000 - elapsedMs));
      }
      setCurrentResult(handResult);
      setResults(nextResults);
      setStreak(handResult.nextStreak);
      onRecordAnswer(currentSpot.id, action, currentEval);
    },
    [phase, currentSpot, currentEval, currentResult, streak, results, onRecordAnswer],
  );

  const handleNext = useCallback(() => {
    if (phase !== "active" || !currentResult) return;
    if (index + 1 >= QUICK_DRILL_HAND_COUNT) {
      const elapsedSec =
        completedElapsedRef.current !== null
          ? completedElapsedRef.current
          : startedAtRef.current !== null
            ? (performance.now() - startedAtRef.current) / 1000
            : 0;
      finishSprint(results, elapsedSec);
    } else {
      setCurrentResult(null);
      setIndex((i) => i + 1);
    }
  }, [phase, currentResult, index, results, finishSprint]);

  // Desktop keyboard shortcuts for ultra-low friction
  useEffect(() => {
    if (phase !== "active") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      const k = e.key.toLowerCase();
      if (!currentResult) {
        if (k === "f" || k === "1") handleTap("Fold");
        else if (k === "c" || k === "2") handleTap("Call");
        else if (k === "r" || k === "3") handleTap("Raise");
      } else if (k === "enter" || k === " ") {
        if (target?.closest("button, a, [role='tab'], [role='button']")) return;
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, currentResult, handleTap, handleNext]);

  const timeSec = Math.ceil(timeLeftMs / 1000);
  const timePct = Math.max(
    0,
    Math.min(100, (timeLeftMs / (QUICK_DRILL_DURATION_SEC * 1000)) * 100),
  );
  const timerTone = timeSec <= 10 ? "urgent" : timeSec <= 20 ? "warn" : "calm";
  const liveScore = results.reduce((sum, r) => sum + r.points, 0);
  const nextMultiplier = streakMultiplier(streak + 1);
  const activeMultiplier = streak > 0 ? streakMultiplier(streak) : 1;
  const labels = currentSpot ? drillSpotLabels(currentSpot) : null;

  return (
    <section
      className="quick-drill-section"
      aria-label="60-Second Quick Drill Sprint"
      data-testid="quick-drill-sprint"
      ref={sprintRegion}
      tabIndex={target ? -1 : undefined}
    >
      {target && <p className="eyebrow">Targeted Quick Drill · {target.title}</p>}
      {storageWarning && (
        <p className="storage-warning" role="alert">
          Browser storage is unavailable. Your sprint works, but stats will not
          persist after closing this page.
        </p>
      )}

      {phase === "ready" && (
        <div className="sprint-launch-card" data-testid="sprint-launch-card">
          <div className="sprint-launch-badge">
            <Zap size={15} /> 60-SECOND QUICK DRILL SPRINT
          </div>
          <h2>
            Five hands. Sixty seconds.
            <br />
            <em>Zero hesitation.</em>
          </h2>
          <p className="sprint-launch-copy">
            Rapid-fire preflop and postflop spots with instant EV-delta feedback
            on every tap. Chain consecutive optimal calls to unlock{" "}
            <strong>1x → 2x → 3x</strong> streak multipliers.
          </p>

          <div className="sprint-launch-metrics">
            <div>
              <Trophy size={18} />
              <strong>{stats.bestScore > 0 ? `${stats.bestScore} pts` : "—"}</strong>
              <span>Best sprint score</span>
            </div>
            <div>
              <Flame size={18} />
              <strong>{stats.sprintsCompleted}</strong>
              <span>Sprints completed</span>
            </div>
            <div>
              <Timer size={18} />
              <strong>
                {stats.bestTimeSec !== null ? `${stats.bestTimeSec.toFixed(1)}s` : "60s"}
              </strong>
              <span>{stats.bestTimeSec !== null ? "Fastest 5/5" : "Clock limit"}</span>
            </div>
          </div>

          <div className="sprint-launch-actions">
            <button
              type="button"
              className="primary-button sprint-start-btn"
              onClick={startSprint}
              data-testid="sprint-start-btn"
            >
              <Zap size={17} /> Start 60s Sprint <ArrowRight size={17} />
            </button>
            <span className="sprint-prefetch-status" aria-live="polite">
              {readyCount >= QUICK_DRILL_HAND_COUNT ? (
                <>
                  <CheckCircle2 size={14} /> All 5 spots pre-loaded · instant taps
                </>
              ) : (
                <>
                  <LoaderCircle size={14} className="spin" /> Preparing spots (
                  {readyCount}/{QUICK_DRILL_HAND_COUNT})…
                </>
              )}
            </span>
          </div>
        </div>
      )}

      {phase === "active" && currentSpot && labels && (
        <div className="sprint-active" data-testid="sprint-active">
          <div className="sprint-hud">
            <div className={`sprint-timer sprint-timer-${timerTone}`} data-testid="sprint-timer">
              <Timer size={16} />
              <strong>{timeSec}s</strong>
              <div className="sprint-timer-bar" aria-hidden="true">
                <span style={{ width: `${timePct}%` }} />
              </div>
            </div>

            <div className="sprint-hud-stats">
              <span className="sprint-hand-pill" data-testid="sprint-hand-counter">
                Hand {index + 1}/{QUICK_DRILL_HAND_COUNT}
              </span>
              <span className="sprint-score-pill" data-testid="sprint-score">
                {liveScore} pts
              </span>
              <span
                className={`sprint-mult-pill mult-${activeMultiplier}`}
                data-testid="sprint-multiplier"
              >
                <Flame size={13} /> {activeMultiplier}x
                {streak > 0 ? ` · ${streak} streak` : ` (next ${nextMultiplier}x)`}
              </span>
            </div>
          </div>

          <div className="drill-progress" aria-label={`Sprint hand ${index + 1} of ${QUICK_DRILL_HAND_COUNT}`}>
            <span>
              HAND {index + 1} OF {QUICK_DRILL_HAND_COUNT}
            </span>
            <div>
              {spots.map((s, i) => {
                const res = results[i];
                return (
                  <span
                    key={s.id}
                    className={
                      res
                        ? res.isOptimal
                          ? "done"
                          : "missed"
                        : i === index
                          ? "current"
                          : ""
                    }
                  />
                );
              })}
            </div>
            <span>{results.filter((r) => r.isOptimal).length} optimal</span>
          </div>

          <div className="sprint-grid">
            <section className="challenge-card sprint-card" aria-label="Quick drill spot">
              <div className="challenge-topline">
                <span>
                  <Zap size={14} /> {currentSpot.category}
                </span>
                <span>
                  {labels.street} · You act from {drillHeroPositionPhrase(currentSpot.table)}
                </span>
              </div>

              <div className="challenge-felt sprint-felt">
                <div className="leak-felt-pot">
                  <span>
                    <Spade size={12} fill="currentColor" /> IN THE POT
                  </span>
                  <strong>{labels.potLabel}</strong>
                </div>

                {currentSpot.table.street > 0 ? (
                  <>
                    <p className="eyebrow">THE BOARD</p>
                    <div className="challenge-board">
                      {currentSpot.table.board
                        .slice(0, BOARD_COUNT[currentSpot.table.street])
                        .map((card, i) => (
                          <PlayingCard key={i} card={card} small />
                        ))}
                    </div>
                  </>
                ) : (
                  <div className="challenge-board">
                    <p className="preflop-label">Preflop decision.</p>
                  </div>
                )}

                <div className="leak-felt-divider" />

                <div className="leak-felt-hero">
                  <div className="leak-felt-hero-cards">
                    {currentSpot.table.hero.map((card, i) => (
                      <PlayingCard key={i} card={card} />
                    ))}
                  </div>
                  <div className="leak-felt-hero-meta">
                    <span className="eyebrow">YOUR HAND</span>
                    <strong>{labels.stackLabel} behind</strong>
                  </div>
                </div>
              </div>

              <div className="leak-drill-meta">
                <span className="leak-meta-opponents">{labels.opponentSummary}</span>
                <span className="leak-meta-call">
                  <Coins size={15} /> {labels.toCallLabel}
                </span>
              </div>

              <div className="challenge-pick sprint-pick">
                {errors[index] ? (
                  <p className="challenge-error" role="alert">
                    {errors[index]}
                  </p>
                ) : !currentEval ? (
                  <p className="challenge-loading" role="status">
                    <LoaderCircle className="spin" size={16} /> Loading spot…
                  </p>
                ) : (
                  <>
                    <div className="choice-buttons sprint-choice-buttons">
                      {ACTIONS.map((action) => {
                        const available = drillActionAvailable(currentSpot.table, action);
                        const label = drillActionTitle(currentSpot.table, action);
                        const isSelected = currentResult?.action === action;
                        const isBest = Boolean(
                          currentResult && currentEval.best === action,
                        );
                        return (
                          <button
                            key={action}
                            type="button"
                            className={`${isSelected ? "selected" : ""} ${isBest ? "recommended" : ""}`}
                            disabled={Boolean(currentResult) || !available}
                            onClick={() => handleTap(action)}
                            data-testid={`sprint-action-${action.toLowerCase()}`}
                          >
                            {isBest && <Check size={16} />}
                            <span>{label}</span>
                            {action === "Raise" && available && (
                              <small>
                                {label === "Bet"
                                  ? labels.raiseToLabel
                                  : `To ${labels.raiseToLabel}`}
                              </small>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {!currentResult && (
                      <small className="sprint-kbd-hint">
                        Tap a move (or press F / C / R) for instant EV-delta feedback.
                      </small>
                    )}
                  </>
                )}
              </div>
            </section>

            <aside
              className={`sprint-feedback-panel ${currentResult ? "revealed" : ""}`}
              aria-live="polite"
              data-testid="sprint-feedback"
            >
              {currentResult && currentEval ? (
                <>
                  <div
                    className={`sprint-verdict-banner ${currentResult.isOptimal ? "optimal" : "suboptimal"}`}
                    data-testid="sprint-ev-delta"
                  >
                    <div className="sprint-verdict-top">
                      <span>
                        {currentResult.isOptimal ? (
                          <CheckCircle2 size={18} />
                        ) : (
                          <X size={18} />
                        )}
                        <strong>
                          {sprintVerdict(currentSpot.table, currentResult)}
                        </strong>
                      </span>
                      <span className="sprint-ev-delta-badge">
                        {currentResult.evDelta === 0
                          ? "+0.00 BB"
                          : `${formatSignedBB(currentResult.evDelta)} vs ${drillActionTitle(currentSpot.table, currentResult.bestAction)}`}
                      </span>
                    </div>
                    <div className="sprint-verdict-sub">
                      {currentResult.isOptimal ? (
                        <span>
                          +{currentResult.points} pts ·{" "}
                          <strong>{currentResult.multiplier}x</strong> streak multiplier
                        </span>
                      ) : (
                        <span>
                          Streak reset to 1x · Best play:{" "}
                          <strong>
                            {drillActionTitle(currentSpot.table, currentResult.bestAction)}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="ev-heading">
                    <strong>Instant EV breakdown</strong>
                    <span>Showdown EV (BB)</span>
                  </div>
                  <div className="ev-comparison">
                    {currentEval.values.map((row) => {
                      const isBest = row.action === currentEval.best;
                      const isChosen = row.action === currentResult.action;
                      return (
                        <div
                          key={row.action}
                          className={isBest ? "river-choice" : ""}
                        >
                          <span>
                            {drillActionTitle(currentSpot.table, row.action)}
                            {isChosen && <small>YOU</small>}
                            {isBest && <small>BEST</small>}
                          </span>
                          <strong>{formatSignedBB(row.value)}</strong>
                        </div>
                      );
                    })}
                  </div>

                  <p className="sprint-explanation">
                    <strong>{currentEval.hand}.</strong> {currentEval.explanation}
                  </p>

                  <button
                    type="button"
                    className="primary-button sprint-next-btn"
                    onClick={handleNext}
                    data-testid="sprint-next-btn"
                  >
                    {index + 1 >= QUICK_DRILL_HAND_COUNT
                      ? "Finish & view summary"
                      : `Next hand (${index + 2}/${QUICK_DRILL_HAND_COUNT})`}{" "}
                    <ArrowRight size={17} />
                  </button>
                </>
              ) : (
                <div className="sprint-standby">
                  <Zap size={28} strokeWidth={1.4} />
                  <p className="eyebrow">STREAK MULTIPLIER ACTIVE</p>
                  <h3>
                    Trust your <em>first read.</em>
                  </h3>
                  <p>
                    Optimal plays within 0.10 BB of best EV build your multiplier:{" "}
                    <strong>1x → 2x → 3x</strong>. Every hand updates your Leak
                    Tracker and Daily Streak.
                  </p>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}

      {phase === "summary" && summary && (
        <section
          className="trainer-complete sprint-summary-card"
          aria-label="Quick drill sprint summary"
          data-testid="sprint-summary-card"
        >
          <div className="completion-icon">
            <Trophy size={38} strokeWidth={1.25} />
          </div>
          <p className="eyebrow">
            {summary.completedInTime
              ? "60-SECOND SPRINT COMPLETE"
              : "TIME’S UP · SPRINT SUMMARY"}
          </p>
          <h2>
            {summary.score} <em>points.</em>
          </h2>
          <p className="sprint-summary-lead">
            You nailed{" "}
            <strong>
              {summary.optimalCount} of {summary.answeredCount}
            </strong>{" "}
            decisions ({summary.accuracyPct}%) in{" "}
            <strong>{summary.elapsedSeconds.toFixed(1)}s</strong>
            {summary.completedInTime && summary.remainingSeconds > 0
              ? ` · ${summary.remainingSeconds.toFixed(1)}s left on the clock`
              : ""}.
          </p>

          <div className="sprint-summary-stats">
            <div>
              <span>OPTIMAL CALLS</span>
              <strong>
                {summary.optimalCount}/{summary.totalHands}
              </strong>
            </div>
            <div>
              <span>MAX MULTIPLIER</span>
              <strong>
                {summary.maxMultiplier}x ({summary.maxStreak} streak)
              </strong>
            </div>
            <div>
              <span>TOTAL EV DELTA</span>
              <strong>
                {summary.totalEvDeltaBB === 0
                  ? "+0.00 BB"
                  : formatSignedBB(summary.totalEvDeltaBB)}
              </strong>
            </div>
            <div>
              <span>PERSONAL BEST</span>
              <strong>{stats.bestScore} pts</strong>
            </div>
          </div>

          {summary.answeredCount > 0 && (
            <p className="sprint-sync-pill" data-testid="sprint-sync-badge">
              <CheckCircle2 size={15} /> Synced to Daily Streak &amp; Leak Tracker
            </p>
          )}

          <div className="sprint-summary-actions">
            <button
              type="button"
              className="primary-button"
              onClick={restartNewSprint}
              data-testid="sprint-again-btn"
            >
              <RotateCcw size={16} /> Sprint again
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={onBackToDaily}
            >
              Back to Daily 5
            </button>
          </div>
        </section>
      )}
      {phase === "summary" && summary && <AdBanner placement="sprint" />}
    </section>
  );
}
