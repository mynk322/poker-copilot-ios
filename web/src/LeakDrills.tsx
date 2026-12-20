import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  Check,
  CheckCircle2,
  Coins,
  Crosshair,
  LoaderCircle,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Spade,
  Target,
} from "lucide-react";
import { PlayingCard } from "./components";
import {
  acceptsLeakDrillAction,
  buildLeakDrillDeck,
  drillActionAvailable,
  drillActionTitle,
  drillHeroPositionPhrase,
  drillSpotLabels,
  formatSignedBB,
  isSpotMastered,
  leakDrillAccuracy,
  masteredCount,
  recordLeakDrillAnswer,
} from "./leak-drills";
import type {
  LeakDrillEvaluation,
  LeakDrillProgressMap,
  LeakDrillSpot,
} from "./leak-drills";
import type { Choice } from "./spots";
import { BOARD_COUNT } from "./types";
import type { SavedHand } from "./types";

const ACTIONS: readonly Choice[] = ["Fold", "Call", "Raise"];

export function LeakDrillsCard({
  hands,
  progress,
  onOpen,
}: {
  hands: SavedHand[];
  progress: LeakDrillProgressMap;
  onOpen: () => void;
}) {
  const deck = useMemo(() => buildLeakDrillDeck(hands), [hands]);
  const mastered = masteredCount(progress, deck.spots);
  return (
    <button
      type="button"
      className="leak-entry-card"
      onClick={onOpen}
      data-testid="leak-drills-playbook-entry"
    >
      <div className="leak-entry-top">
        <span className="leak-entry-eyebrow">
          <Crosshair size={15} />
          {deck.isStarter ? "STARTER LEAK PACK" : "FROM YOUR SAVED HANDS"}
        </span>
        <ArrowUpRight size={18} className="leak-entry-arrow" />
      </div>
      <h2>Personalized Leak Drills</h2>
      <p>
        {deck.isStarter
          ? "Practice five common leaks while you build your hand journal."
          : "Replay your toughest decisions before revealing the advice."}
      </p>
      <div className="leak-entry-footer">
        <span className="leak-mastery-pill">
          <CheckCircle2 size={14} />
          {mastered}/{deck.spots.length} mastered
        </span>
        <span className="leak-entry-cta">Start drilling</span>
      </div>
    </button>
  );
}

export function SavedHandsLeakDrillBanner({
  hands,
  progress,
  onOpen,
}: {
  hands: SavedHand[];
  progress: LeakDrillProgressMap;
  onOpen: () => void;
}) {
  const deck = useMemo(() => buildLeakDrillDeck(hands), [hands]);
  const mastered = masteredCount(progress, deck.spots);
  return (
    <button
      type="button"
      className="saved-leak-banner"
      onClick={onOpen}
      data-testid="saved-hands-leak-drill-entry"
    >
      <span className="saved-leak-icon" aria-hidden="true">
        <Crosshair size={19} />
      </span>
      <span className="saved-leak-body">
        <span className="eyebrow">Top study focus</span>
        <strong>{deck.topFocus}</strong>
        <small>
          Practice leak drills · {mastered}/{deck.spots.length} mastered
        </small>
      </span>
      <span className="saved-leak-action" aria-hidden="true">
        Drill <ArrowUpRight size={15} />
      </span>
    </button>
  );
}

function useLeakDrillEvaluation(
  spot: LeakDrillSpot | undefined,
  assumeUniformRiver: boolean,
  retry: number,
) {
  const [evaluation, setEvaluation] = useState<LeakDrillEvaluation | null>(null);
  const [error, setError] = useState("");
  const reqId = useRef(0);

  useEffect(() => {
    setEvaluation(null);
    setError("");
    if (!spot) return;
    const id = ++reqId.current;
    let worker: Worker | undefined;
    try {
      worker = new Worker(new URL("./leak-drill.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({ data }) => {
        if (data.id !== id) return;
        if (data.evaluation) setEvaluation(data.evaluation);
        else setError(data.error || "This spot could not be evaluated.");
      };
      worker.onerror = () => {
        if (reqId.current !== id) return;
        setError("This spot could not be evaluated.");
      };
      worker.postMessage({ id, spot, assumeUniformRiver });
    } catch {
      setError("This spot could not be evaluated.");
    }
    return () => worker?.terminate();
  }, [spot, assumeUniformRiver, retry]);

  return { evaluation, error };
}

export function LeakDrillsPage({
  hands,
  progress,
  onProgress,
  storageError,
  backLabel,
  onBack,
}: {
  hands: SavedHand[];
  progress: LeakDrillProgressMap;
  onProgress: (next: LeakDrillProgressMap) => void;
  storageError: boolean;
  backLabel: string;
  onBack: () => void;
}) {
  // Capture the deck snapshot for the active round so navigating back or drilling stays consistent.
  const deck = useMemo(() => buildLeakDrillDeck(hands), [hands]);
  const [index, setIndex] = useState(0);
  const [roundCorrect, setRoundCorrect] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [assumeUniformRiver, setAssumeUniformRiver] = useState(false);
  const [retry, setRetry] = useState(0);

  const feedbackRef = useRef<HTMLElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  // Reset round if deck identity changes completely (e.g., user added mistakes in another tab).
  const deckSignature = useMemo(
    () => deck.spots.map((s) => s.id).join("|"),
    [deck.spots],
  );
  const prevSignature = useRef(deckSignature);
  useEffect(() => {
    if (prevSignature.current !== deckSignature) {
      prevSignature.current = deckSignature;
      setIndex(0);
      setRoundCorrect(0);
      setSkipped(0);
      setChoice(null);
      setAssumeUniformRiver(false);
      setRetry(0);
    }
  }, [deckSignature]);

  const drill = deck.spots[index];
  const { evaluation, error } = useLeakDrillEvaluation(
    choice ? undefined : drill,
    assumeUniformRiver,
    retry,
  );
  const [revealedEvaluation, setRevealedEvaluation] =
    useState<LeakDrillEvaluation | null>(null);

  const activeEvaluation = choice ? revealedEvaluation : evaluation;
  const needsRiverRanges = Boolean(
    error && /River value\/bluff range needed/i.test(error),
  );
  const mastered = masteredCount(progress, deck.spots);
  const masteryLabel = `${mastered}/${deck.spots.length} mastered`;

  const resetSpot = () => {
    setChoice(null);
    setRevealedEvaluation(null);
    setAssumeUniformRiver(false);
    setRetry(0);
  };

  const handleAnswer = (action: Choice) => {
    if (!drill || choice || !evaluation || !drillActionAvailable(drill.table, action)) {
      return;
    }
    const nextProgress = recordLeakDrillAnswer(progress, drill.id, action, evaluation);
    onProgress(nextProgress);
    if (acceptsLeakDrillAction(evaluation, action)) {
      setRoundCorrect((c) => c + 1);
    }
    setRevealedEvaluation(evaluation);
    setChoice(action);
    requestAnimationFrame(() => {
      feedbackRef.current?.focus({ preventScroll: true });
      feedbackRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  };

  const handleNext = () => {
    resetSpot();
    setIndex((i) => i + 1);
    requestAnimationFrame(() => {
      topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const handleSkip = () => {
    if (!error) return;
    setSkipped((s) => s + 1);
    handleNext();
  };

  const handleDrillAgain = () => {
    setRoundCorrect(0);
    setSkipped(0);
    resetSpot();
    setIndex(0);
    requestAnimationFrame(() => {
      topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const isComplete = index >= deck.spots.length;
  const labels = drill ? drillSpotLabels(drill) : null;
  const spotProgress = drill ? progress[drill.id] : undefined;
  const spotMastered = isSpotMastered(spotProgress);
  const answeredCount = Math.max(0, index - skipped);

  return (
    <div className="leak-drills-page" ref={topRef}>
      <div className="leak-drills-nav">
        <button type="button" className="text-button" onClick={onBack}>
          <ArrowLeft size={16} /> {backLabel}
        </button>
        <span className="leak-mastery-pill" data-testid="leak-mastery-header">
          <CheckCircle2 size={14} /> {masteryLabel}
        </span>
      </div>

      <div className="page-title">
        <div>
          <p className="eyebrow">
            {deck.isStarter ? "STARTER LEAK PACK" : "PERSONALIZED PRACTICE"}
          </p>
          <h1>
            Personalized leak drills<span>.</span>
          </h1>
          <p className="page-subtitle">
            {deck.isStarter
              ? "Five classic decision spots to sharpen your instincts while you build your hand journal."
              : "Replay your tagged mistakes and action differences choice-first."}
          </p>
        </div>
      </div>

      {storageError && (
        <p className="storage-warning" role="alert">
          Browser storage is unavailable. Your drill works, but mastery progress
          will not survive closing this page.
        </p>
      )}

      {isComplete ? (
        <section
          className="trainer-complete leak-complete"
          aria-label="Leak drill round complete"
          data-testid="leak-drill-summary"
        >
          <div className="completion-icon">
            <Award size={38} strokeWidth={1.3} />
          </div>
          <p className="eyebrow">PRACTICE COMPLETE</p>
          <h2>
            A little <em>sharper.</em>
          </h2>
          <div className="leak-summary-card">
            <strong>
              {index === skipped
                ? "No spots answered this round"
                : `${roundCorrect}/${answeredCount} correct this round`}
            </strong>
            {skipped > 0 && <p className="muted">{skipped} skipped</p>}
            <p className="leak-summary-mastery">
              {masteryLabel} · {leakDrillAccuracy(progress)} all-time accuracy
            </p>
            <p className="muted">
              Master a spot with two correct answers. Your progress is saved
              separately from your hand journal.
            </p>
          </div>
          <div className="leak-complete-actions">
            <button
              type="button"
              className="primary-button"
              onClick={handleDrillAgain}
              data-testid="leak-drill-again"
            >
              <RotateCcw size={16} /> Drill again
            </button>
            <button type="button" className="secondary-button" onClick={onBack}>
              {backLabel}
            </button>
          </div>
        </section>
      ) : drill && labels ? (
        <>
          <div
            className="drill-progress"
            aria-label={`Spot ${index + 1} of ${deck.spots.length}`}
          >
            <span>
              SPOT {index + 1} OF {deck.spots.length}
            </span>
            <div>
              {deck.spots.map((s, i) => (
                <span
                  key={s.id}
                  className={
                    i < index || (i === index && choice)
                      ? "done"
                      : i === index
                        ? "current"
                        : ""
                  }
                />
              ))}
            </div>
            <span>{masteryLabel}</span>
          </div>

          <div className="challenge-layout">
            <section
              className="challenge-card leak-drill-card"
              aria-label="Leak drill spot"
            >
              <div className="challenge-topline">
                <span>
                  <Crosshair size={14} /> {drill.category}
                </span>
                <span>
                  {labels.street} · You act from {drillHeroPositionPhrase(drill.table)}
                </span>
              </div>

              <div className="leak-spot-header">
                <h2>{drill.title}</h2>
              </div>

              <div className="challenge-felt">
                <div className="leak-felt-pot">
                  <span>
                    <Spade size={12} fill="currentColor" /> IN THE POT
                  </span>
                  <strong>{labels.potLabel}</strong>
                </div>

                {drill.table.street > 0 && (
                  <>
                    <p className="eyebrow">THE BOARD</p>
                    <div className="challenge-board">
                      {drill.table.board
                        .slice(0, BOARD_COUNT[drill.table.street])
                        .map((card, i) => (
                          <PlayingCard key={i} card={card} small />
                        ))}
                    </div>
                  </>
                )}
                {drill.table.street === 0 && (
                  <div className="challenge-board">
                    <p className="preflop-label">The story starts preflop.</p>
                  </div>
                )}

                <div className="leak-felt-divider" />

                <div className="leak-felt-hero">
                  <div className="leak-felt-hero-cards">
                    {drill.table.hero.map((card, i) => (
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

              <div className="challenge-pick">
                <p>{choice ? "Your decision is in." : "What would you do?"}</p>

                {error && !choice ? (
                  <div className="challenge-error leak-drill-error" role="alert">
                    <p>
                      {needsRiverRanges
                        ? "This saved river spot has no explicit opponent betting range. Use a uniform-range assumption to evaluate it, or skip this spot."
                        : "This spot couldn’t be prepared. Your progress is safe."}
                    </p>
                    <div className="leak-error-actions">
                      {needsRiverRanges ? (
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => setAssumeUniformRiver(true)}
                        >
                          Use uniform river range
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => setRetry((r) => r + 1)}
                        >
                          <RotateCcw size={15} /> Try again
                        </button>
                      )}
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={handleSkip}
                        data-testid="leak-drill-skip"
                      >
                        <SkipForward size={15} /> Skip spot
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {!activeEvaluation && !choice && (
                      <p className="challenge-loading" role="status">
                        <LoaderCircle className="spin" size={16} /> Preparing this spot…
                      </p>
                    )}
                    <div className="choice-buttons">
                      {ACTIONS.map((action) => {
                        const available = drillActionAvailable(drill.table, action);
                        const label = drillActionTitle(drill.table, action);
                        const isSelected = choice === action;
                        const isBest = Boolean(
                          choice && activeEvaluation?.best === action,
                        );
                        return (
                          <button
                            key={action}
                            type="button"
                            className={`${isSelected ? "selected" : ""} ${isBest ? "recommended" : ""}`}
                            disabled={Boolean(choice) || !activeEvaluation || !available}
                            onClick={() => handleAnswer(action)}
                            data-testid={`leak-drill-${action.toLowerCase()}`}
                          >
                            {isBest && <Check size={16} />}
                            <span>{label}</span>
                            {!available ? (
                              <small>Unavailable</small>
                            ) : action === "Raise" ? (
                              <small>
                                {label === "Bet"
                                  ? labels.raiseToLabel
                                  : `To ${labels.raiseToLabel}`}
                              </small>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                    {!choice && (
                      <small>
                        Choose first. Expected value, coaching note, and any saved
                        journal action stay hidden until you commit.
                      </small>
                    )}
                  </>
                )}
              </div>
            </section>

            <aside
              ref={feedbackRef}
              tabIndex={-1}
              aria-label="Leak drill coaching feedback"
              className={`challenge-insight ${choice ? "revealed" : ""}`}
              aria-live="polite"
              data-testid="leak-drill-feedback"
            >
              {choice && activeEvaluation ? (
                <>
                  <p className="eyebrow">EXPECTED VALUE · BIG BLINDS</p>
                  <h2>
                    {acceptsLeakDrillAction(activeEvaluation, choice) ? (
                      <>
                        Good <em>decision.</em>
                      </>
                    ) : (
                      <>
                        A better line was <em>available.</em>
                      </>
                    )}
                  </h2>

                  <div className="ev-heading">
                    <strong>Compare the plays</strong>
                    <span>Showdown EV</span>
                  </div>
                  <div className="ev-comparison">
                    {activeEvaluation.values.map((row) => {
                      const isBest = row.action === activeEvaluation.best;
                      const isChosen = row.action === choice;
                      return (
                        <div
                          key={row.action}
                          className={isBest ? "river-choice" : ""}
                        >
                          <span>
                            {drillActionTitle(drill.table, row.action)}
                            {isChosen && <small>YOU</small>}
                            {isBest && <small>BEST</small>}
                          </span>
                          <strong>{formatSignedBB(row.value)}</strong>
                        </div>
                      );
                    })}
                  </div>

                  <p className="leak-hand-summary">{activeEvaluation.hand}</p>
                  <p className="reveal-reason">{activeEvaluation.explanation}</p>

                  {acceptsLeakDrillAction(activeEvaluation, choice) &&
                    choice !== activeEvaluation.best && (
                      <p className="help-text">
                        Within 0.1 BB of the best estimate counts as correct.
                      </p>
                    )}

                  <div className="leak-feedback-divider" />

                  <p className="leak-mastery-status">
                    <CheckCircle2 size={15} />
                    {spotMastered
                      ? "Spot mastered"
                      : `${spotProgress?.correct ?? 0}/2 correct to master`}
                  </p>

                  {!drill.isStarter && (
                    <div
                      className="leak-journal-reveal"
                      data-testid="leak-drill-original"
                    >
                      <p className="eyebrow">FROM YOUR JOURNAL</p>
                      <p>
                        You played:{" "}
                        <strong>{drill.originalAction ?? "Not recorded"}</strong> ·
                        Saved advice:{" "}
                        <strong>{drill.advisedAction ?? "Not recorded"}</strong>
                      </p>
                    </div>
                  )}

                  <p className="help-text">{drill.reason}</p>

                  {activeEvaluation.assumedUniformRiver && (
                    <p className="ev-caveat">
                      Uniform legal range assumed for missing river bettor read.
                    </p>
                  )}

                  <p className="ev-caveat">
                    Estimates assume a showdown, a called raise against the same
                    ranges, no future bets or rake, and one shared pot rather than
                    separate side pots.
                  </p>

                  <button
                    type="button"
                    className="primary-button next-spot"
                    onClick={handleNext}
                    data-testid="leak-drill-next"
                  >
                    {index + 1 === deck.spots.length
                      ? "See my progress"
                      : "Next spot"}{" "}
                    <ArrowRight size={17} />
                  </button>
                </>
              ) : (
                <>
                  <div className="insight-mark">
                    <Target size={29} strokeWidth={1.3} />
                  </div>
                  <p className="eyebrow">CHOICE-FIRST REPLAY</p>
                  <h2>
                    Good decisions
                    <br />
                    start with <em>you.</em>
                  </h2>
                  <p>
                    Read the board. Weigh the price. Commit to Fold, Call, or Raise
                    before seeing the EV comparison and coaching note.
                  </p>
                  <div className="insight-rule" />
                  <p className="muted">
                    <ShieldCheck
                      size={14}
                      style={{ verticalAlign: "-2px", marginRight: "6px" }}
                    />
                    Mastery progress stays in this browser and never edits your
                    saved hand journal.
                  </p>
                </>
              )}
            </aside>
          </div>
        </>
      ) : null}
    </div>
  );
}
