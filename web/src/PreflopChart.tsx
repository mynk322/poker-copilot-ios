import { useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Flame,
  Grid3X3,
  MousePointer2,
  RotateCcw,
  Spade,
  Target,
  X,
} from "lucide-react";
import { RANKS } from "./types";
import {
  availableOpeners,
  availablePositions,
  comboCount,
  compareTendencyShift,
  EXPLOIT_TENDENCIES,
  HAND_CLASSES,
  handCategory,
  handExplanation,
  normalizeSpot,
  POSITIONS,
  POSITION_INFO,
  recommendHand,
} from "./preflop";
import type { ExploitTendency, RangeAction, RangeSpot, TableSize } from "./preflop";
import {
  RANGE_QUIZ_HAND_COUNT,
  availableRangeActions,
  buildRangeQuizDeck,
  checkRangeDecision,
  rangeAccuracyLabel,
  readRangeTrainerStats,
  recordRangeAnswer,
  recordRangeRoundComplete,
  writeRangeTrainerStats,
} from "./range-trainer";
import type { RangeDecisionResult, RangeTrainerStats } from "./range-trainer";
import "./preflop.css";

const ACTIONS: RangeAction[] = ["Raise", "Call", "Fold"];
const formatDelta = (delta: number) => delta === 0 ? "0.0 pp" : `${delta > 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)} pp`;

type LabMode = "explore" | "trainer";
type QuizMode = "hands" | "matrix";

export function PreflopChart({
  onRecordRangeDecision,
  onMarkStudyDay,
  onLoadComboToLiveTable,
}: {
  onRecordRangeDecision?: (
    spot: RangeSpot,
    hand: string,
    guess: RangeAction,
  ) => void;
  onMarkStudyDay?: () => void;
  onLoadComboToLiveTable?: (hand: string, spot: RangeSpot, tendency: ExploitTendency) => void;
}) {
  const [spot, setSpot] = useState<RangeSpot>({
    size: 6,
    position: "BTN",
    scenario: "open",
    opener: "CO",
  });
  const [selected, setSelected] = useState("AKs");
  const [largeCells, setLargeCells] = useState(() =>
    window.matchMedia("(max-width: 600px)").matches,
  );
  const [labMode, setLabMode] = useState<LabMode>("explore");
  const [tendency, setTendency] = useState<ExploitTendency>("Balanced");
  const [quizMode, setQuizMode] = useState<QuizMode>("hands");
  const [quizSeed, setQuizSeed] = useState(() => Date.now());
  const [quizIndex, setQuizIndex] = useState(0);
  const [handResults, setHandResults] = useState<Record<string, RangeDecisionResult>>({});
  const [lastResult, setLastResult] = useState<RangeDecisionResult | null>(null);
  const [matrixBrush, setMatrixBrush] = useState<RangeAction>("Raise");
  const [matrixResults, setMatrixResults] = useState<Record<string, RangeDecisionResult>>({});
  const [revealMatrix, setRevealMatrix] = useState(false);
  const [stats, setStats] = useState<RangeTrainerStats>(readRangeTrainerStats);
  const [syncedToday, setSyncedToday] = useState(false);

  const coach = useRef<HTMLElement>(null);
  const selectionSummary = useRef<HTMLDivElement>(null);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);

  const resetQuizForSpot = (nextSpot: RangeSpot) => {
    setQuizSeed((s) => s + 7919);
    setQuizIndex(0);
    setHandResults({});
    setLastResult(null);
    setMatrixResults({});
    setRevealMatrix(false);
    const avail = availableRangeActions(nextSpot);
    if (!avail.includes(matrixBrush)) {
      setMatrixBrush(avail[0]);
    }
  };

  const updateSpot = (patch: Partial<RangeSpot>) => {
    const next = normalizeSpot({ ...spot, ...patch });
    if (
      next.size === spot.size &&
      next.position === spot.position &&
      next.scenario === spot.scenario &&
      next.opener === spot.opener
    ) {
      return;
    }
    setSpot(next);
    resetQuizForSpot(next);
  };

  const isTrainer = labMode === "trainer";
  const activeTendency = isTrainer ? "Balanced" : tendency;
  const positions = availablePositions(spot.size, spot.scenario);
  const balancedActions = useMemo(
    () => HAND_CLASSES.map((hand) => recommendHand(hand, spot)),
    [spot],
  );
  const actions = useMemo(
    () => activeTendency === "Balanced" ? balancedActions : HAND_CLASSES.map((hand) => recommendHand(hand, spot, activeTendency)),
    [spot, activeTendency, balancedActions],
  );
  const shift = useMemo(
    () => activeTendency === "Balanced" ? null : compareTendencyShift(spot, activeTendency),
    [spot, activeTendency],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        ACTIONS.map((a) => [
          a,
          HAND_CLASSES.reduce(
            (sum, hand, idx) => sum + (actions[idx] === a ? comboCount(hand) : 0),
            0,
          ),
        ]),
      ) as Record<RangeAction, number>,
    [actions],
  );

  const quizDeck = useMemo(
    () => buildRangeQuizDeck(spot, RANGE_QUIZ_HAND_COUNT, quizSeed),
    [spot, quizSeed],
  );
  const availActions = useMemo(() => availableRangeActions(spot), [spot]);
  const activeBrush = availActions.includes(matrixBrush) ? matrixBrush : availActions[0];

  const action = actions[HAND_CLASSES.indexOf(selected)];
  const info = POSITION_INFO[spot.position];
  const seatLabel = spot.size === 2 && spot.position === "SB" ? "SB / BTN" : spot.position;
  const loadCombo = onLoadComboToLiveTable && (() => onLoadComboToLiveTable(selected, spot, tendency));

  const isHandsQuiz = isTrainer && quizMode === "hands";
  const isMatrixQuiz = isTrainer && quizMode === "matrix";
  const quizComplete = isHandsQuiz && quizIndex >= quizDeck.length;
  const targetHand = isHandsQuiz && !quizComplete ? quizDeck[quizIndex] : null;
  const currentHandResult = targetHand ? handResults[targetHand] ?? null : null;

  const handsRoundCorrect = Object.values(handResults).filter((r) => r.correct).length;
  const matrixEntries = Object.values(matrixResults);
  const matrixCorrect = matrixEntries.filter((r) => r.correct).length;

  const persistAnswer = (hand: string, guess: RangeAction) => {
    const result = checkRangeDecision(hand, spot, guess);
    const nextStats = recordRangeAnswer(readRangeTrainerStats(), spot.position, result.correct);
    setStats(nextStats);
    writeRangeTrainerStats(nextStats);
    onRecordRangeDecision?.(spot, hand, guess);
    return { result, nextStats };
  };

  const handleHandGuess = (guess: RangeAction) => {
    if (!targetHand || currentHandResult) return;
    const { result } = persistAnswer(targetHand, guess);
    setHandResults((prev) => ({ ...prev, [targetHand]: result }));
    setLastResult(result);
    setSelected(targetHand);
    const answeredSoFar = Object.keys(handResults).length + 1;
    if (answeredSoFar >= 5 || answeredSoFar >= quizDeck.length) {
      onMarkStudyDay?.();
      setSyncedToday(true);
    }
  };

  const handleNextQuizHand = () => {
    if (!currentHandResult) return;
    const nextIdx = quizIndex + 1;
    setQuizIndex(nextIdx);
    if (nextIdx >= quizDeck.length) {
      const updated = recordRangeRoundComplete(readRangeTrainerStats());
      setStats(updated);
      writeRangeTrainerStats(updated);
      onMarkStudyDay?.();
      setSyncedToday(true);
    }
  };

  const handleNewHandsRound = () => {
    setQuizSeed((s) => s + 104729);
    setQuizIndex(0);
    setHandResults({});
    setLastResult(null);
  };

  const handleMatrixCellTap = (hand: string) => {
    if (matrixResults[hand]) {
      setSelected(hand);
      setLastResult(matrixResults[hand]);
      return;
    }
    const { result } = persistAnswer(hand, activeBrush);
    const nextCount = Object.keys(matrixResults).length + 1;
    setMatrixResults((prev) => ({ ...prev, [hand]: result }));
    setLastResult(result);
    setSelected(hand);
    if (nextCount >= 5) {
      onMarkStudyDay?.();
      setSyncedToday(true);
    }
  };

  const focusCell = (index: number, block: ScrollLogicalPosition = "nearest") => {
    const cell = cells.current[index];
    if (!cell) return;
    cell.focus({ preventScroll: true });
    cell.scrollIntoView({ block, inline: "nearest" });
    const summary = selectionSummary.current;
    const navigation = document.querySelector<HTMLElement>(".mobile-nav");
    const visibleTop = summary?.offsetHeight
      ? Math.max(8, summary.getBoundingClientRect().bottom + 8)
      : 8;
    const visibleBottom =
      (navigation?.offsetHeight
        ? navigation.getBoundingClientRect().top
        : window.innerHeight) - 8;
    const rect = cell.getBoundingClientRect();
    const offset =
      rect.top < visibleTop
        ? rect.top - visibleTop
        : rect.bottom > visibleBottom
          ? rect.bottom - visibleBottom
          : 0;
    if (offset) window.scrollBy(0, offset);
  };

  const navigate = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const row = Math.floor(index / 13),
      col = index % 13;
    const next =
      event.key === "ArrowRight"
        ? row * 13 + ((col + 1) % 13)
        : event.key === "ArrowLeft"
          ? row * 13 + ((col + 12) % 13)
          : event.key === "ArrowDown"
            ? ((row + 1) % 13) * 13 + col
            : event.key === "ArrowUp"
              ? ((row + 12) % 13) * 13 + col
              : event.key === "Home"
                ? event.ctrlKey
                  ? 0
                  : row * 13
                : event.key === "End"
                  ? event.ctrlKey
                    ? 168
                    : row * 13 + 12
                  : null;
    if (next === null) return;
    event.preventDefault();
    setSelected(HAND_CLASSES[next]);
    focusCell(next);
  };

  const activeResultsMap = isHandsQuiz ? handResults : matrixResults;
  const posStats = stats.byPosition[spot.position];

  return (
    <section className="preflop-study" aria-labelledby="preflop-title">
      <div className="range-section-heading">
        <div>
          <p className="eyebrow">THE FIRST DECISION</p>
          <h2 id="preflop-title">
            A stronger starting point<span>.</span>
          </h2>
          <p>Find your seat. Know your range. Test your instincts.</p>
        </div>
        <div className="range-mode-switch" role="group" aria-label="Preflop Lab mode">
          <button
            type="button"
            aria-pressed={labMode === "explore"}
            onClick={() => setLabMode("explore")}
            data-testid="preflop-mode-explore"
          >
            <Spade size={13} /> Explore
          </button>
          <button
            type="button"
            aria-pressed={labMode === "trainer"}
            onClick={() => setLabMode("trainer")}
            data-testid="preflop-mode-trainer"
          >
            <Target size={13} /> Range Trainer
          </button>
        </div>
      </div>

      <div className="range-workbench" data-testid="range-workbench">
        <div className="range-controls">
          <fieldset className="range-control">
            <legend>Table size</legend>
            <div className="range-segmented">
              {([2, 6, 9] as TableSize[]).map((size) => (
                <button
                  type="button"
                  key={size}
                  aria-pressed={spot.size === size}
                  onClick={() => updateSpot({ size })}
                >
                  {size === 2 ? "Heads-Up" : `${size}-Max`}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="range-control range-scenario">
            <legend>Your situation</legend>
            <div className="range-segmented">
              {(
                [
                  ["open", "Open Raise"],
                  ["facing", "Facing an Open"],
                ] as const
              ).map(([scenario, label]) => (
                <button
                  type="button"
                  key={scenario}
                  aria-pressed={spot.scenario === scenario}
                  onClick={() => updateSpot({ scenario })}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="range-position-bar">
          <fieldset className="range-control">
            <legend>Your position</legend>
            <div className="range-positions">
              {POSITIONS.map((position) => (
                <button
                  type="button"
                  key={position}
                  aria-pressed={spot.position === position}
                  disabled={!positions.includes(position)}
                  title={
                    spot.size === 2 && position === "SB"
                      ? "Small blind / Button"
                      : POSITION_INFO[position].name
                  }
                  onClick={() => updateSpot({ position })}
                >
                  {spot.size === 2 && position === "SB" ? "SB / BTN" : position}
                </button>
              ))}
            </div>
          </fieldset>
          {spot.scenario === "facing" && (
            <label className="range-opener">
              Opened by
              <select
                value={spot.opener}
                onChange={(event) =>
                  updateSpot({ opener: event.target.value as RangeSpot["opener"] })
                }
              >
                {availableOpeners(spot.size, spot.position).map((position) => (
                  <option key={position} value={position}>
                    {position === "SB" && spot.size === 2 ? "SB / BTN" : position}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {!isTrainer && (
          <div className="range-exploit-controls">
            <fieldset className="range-control">
              <legend>Opponent Tendency</legend>
              <div className="range-tendency-tags">
                {EXPLOIT_TENDENCIES.map(({ id, label, summary }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={tendency === id}
                    title={summary}
                    onClick={() => setTendency(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
            <div aria-live="polite">
              {shift && (
                <div className="range-shift-summary">
                  <strong>Live Exploitative Shift</strong>
                  <span>{shift.shiftedCombos} combos shifted across {shift.shiftedHands} cells vs. Balanced</span>
                  <ul aria-label="Percentage-point changes from Balanced">
                    {ACTIONS.map((item) => <li key={item}>{item} <b>{formatDelta(shift.deltas[item])}</b></li>)}
                  </ul>
                  <p>{shift.reason}</p>
                </div>
              )}
            </div>
          </div>
        )}

        {isTrainer ? (
          <div className="range-trainer-bar" data-testid="range-trainer-bar">
            <div className="range-quiz-submodes" role="group" aria-label="Range Trainer quiz mode">
              <button
                type="button"
                aria-pressed={quizMode === "hands"}
                onClick={() => setQuizMode("hands")}
                data-testid="range-quiz-hands-tab"
              >
                <Target size={14} /> Test Hands
              </button>
              <button
                type="button"
                aria-pressed={quizMode === "matrix"}
                onClick={() => setQuizMode("matrix")}
                data-testid="range-quiz-matrix-tab"
              >
                <Grid3X3 size={14} /> Tap Matrix
              </button>
            </div>
            <div className="range-trainer-stats">
              <span data-testid="range-trainer-accuracy">
                <Target size={13} />{" "}
                {rangeAccuracyLabel(stats.attempts, stats.correct)} accuracy
                {stats.attempts > 0 ? ` (${stats.attempts})` : ""}
              </span>
              <span data-testid="range-trainer-streak">
                <Flame size={13} /> {stats.currentStreak} streak
              </span>
              {posStats && (
                <span>
                  {seatLabel}: {rangeAccuracyLabel(posStats.attempts, posStats.correct)}
                </span>
              )}
              {syncedToday && (
                <span className="range-sync-badge" data-testid="range-sync-badge">
                  <CheckCircle2 size={13} /> Streak synced
                </span>
              )}
            </div>
          </div>
        ) : (
          <p className="range-context">
            {spot.size === 2
              ? "Heads-up: the button posts the small blind and acts first preflop."
              : spot.scenario === "open"
                ? "Everyone before you has folded. BB gets a walk, so has no first-in range."
                : "One earlier player opens; everyone else folds. UTG acts first and cannot face an open."}
            {spot.size === 9 &&
              " Six reference positions shown; UTG+1, UTG+2 and LJ are not charted."}
          </p>
        )}

        <div className="range-content">
          <div className="range-matrix-panel">
            <div className="range-matrix-heading">
              <h3>
                {seatLabel}{" "}
                <span>
                  · {spot.scenario === "open" ? "first in" : `vs ${spot.opener} open`}
                </span>
              </h3>
              <span>
                {isHandsQuiz
                  ? `Hand ${Math.min(quizIndex + 1, quizDeck.length)} of ${quizDeck.length}`
                  : isMatrixQuiz
                    ? `${matrixEntries.length} tested · ${rangeAccuracyLabel(matrixEntries.length, matrixCorrect)}`
                    : "169 starting hands"}
              </span>
            </div>

            {isMatrixQuiz ? (
              <div className="range-matrix-brush-bar" data-testid="range-matrix-brush-bar">
                <span className="range-brush-label">Tap cells you would:</span>
                <div className="range-brush-buttons">
                  {availActions.map((act) => (
                    <button
                      key={act}
                      type="button"
                      className={`range-brush-btn range-${act.toLowerCase()}`}
                      aria-pressed={activeBrush === act}
                      onClick={() => setMatrixBrush(act)}
                      data-testid={`range-brush-${act.toLowerCase()}`}
                    >
                      {act}
                    </button>
                  ))}
                </div>
                <div className="range-brush-utils">
                  <button
                    type="button"
                    className="range-util-btn"
                    onClick={() => setRevealMatrix((v) => !v)}
                  >
                    {revealMatrix ? "Hide unguessed" : "Peek range"}
                  </button>
                  <button
                    type="button"
                    className="range-util-btn"
                    onClick={() => {
                      setMatrixResults({});
                      setLastResult(null);
                      setRevealMatrix(false);
                    }}
                  >
                    <RotateCcw size={13} /> Reset
                  </button>
                </div>
              </div>
            ) : (
              <div
                className="range-legend"
                aria-label="Range breakdown by card combinations"
              >
                {ACTIONS.map((item) => (
                  <span key={item}>
                    <i className={`range-dot range-${item.toLowerCase()}`} />
                    <strong>{item}</strong>
                    {!isTrainer && (
                      <span>{((counts[item] / 1326) * 100).toFixed(1)}%</span>
                    )}
                  </span>
                ))}
              </div>
            )}

            <div className="range-view-controls">
              <button
                type="button"
                aria-pressed={largeCells}
                onClick={() => setLargeCells((value) => !value)}
              >
                {largeCells ? "Fit whole chart" : "Larger cells"}
              </button>
              <span>
                {largeCells
                  ? "Scroll sideways to explore all hands."
                  : "Whole-chart overview. Enlarge for easier tapping."}
              </span>
            </div>

            {!isTrainer && (
              <div
                ref={selectionSummary}
                className="range-selection-summary"
                aria-live="polite"
              >
                <strong>{selected}</strong>
                <span className={`range-action-badge range-${action.toLowerCase()}`}>
                  {action}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    coach.current?.focus({ preventScroll: true });
                    coach.current?.scrollIntoView({ block: "start" });
                  }}
                >
                  Hand &amp; position <ArrowUpRight size={14} />
                </button>
                {loadCombo && (
                  <button type="button" className="range-load-combo" onClick={loadCombo}>
                    Load {selected} into Live Table
                  </button>
                )}
              </div>
            )}

            <div
              className={`range-scroll ${largeCells ? "large-cells" : ""}`}
              role="region"
              aria-label="Starting hand chart; scroll horizontally when enlarged"
              tabIndex={0}
            >
              <div className="range-rank-labels" aria-hidden="true">
                <span />
                {RANKS.map((rank) => (
                  <span key={rank}>{rank}</span>
                ))}
              </div>
              <div className="range-matrix-wrap">
                <div className="range-side-labels" aria-hidden="true">
                  {RANKS.map((rank) => (
                    <span key={rank}>{rank}</span>
                  ))}
                </div>
                <div
                  className="range-matrix"
                  role="group"
                  aria-label="13 by 13 starting hand chart"
                  aria-describedby="range-reading-tip"
                >
                  {HAND_CLASSES.map((hand, index) => {
                    const trueAction = actions[index];
                    const shifted = trueAction !== balancedActions[index];
                    const quizRes = isTrainer ? activeResultsMap[hand] : undefined;
                    const isTarget = isHandsQuiz && targetHand === hand;
                    const showColor =
                      !isTrainer || Boolean(quizRes) || (isMatrixQuiz && revealMatrix);
                    const colorClass = showColor
                      ? `range-${trueAction.toLowerCase()}`
                      : "range-masked";
                    const statusClass = quizRes
                      ? quizRes.correct
                        ? "range-quiz-correct"
                        : "range-quiz-wrong"
                      : isTarget
                        ? "range-quiz-target"
                        : "";
                    const isSelected = !isTrainer && selected === hand;

                    return (
                      <button
                        type="button"
                        key={hand}
                        ref={(element) => {
                          cells.current[index] = element;
                        }}
                        className={`range-cell ${colorClass} ${statusClass} ${hand.length === 2 ? "range-pair" : ""} ${isSelected ? "range-selected" : ""} ${shifted ? "range-shifted" : ""}`}
                        aria-label={
                          isTrainer
                            ? `${hand}, ${handCategory(hand)}${quizRes ? `, ${quizRes.correct ? "correct" : "missed"}, ${trueAction}` : isTarget ? ", active quiz hand" : showColor ? `, untested, ${trueAction}` : ", untested"}`
                            : `${hand}, ${handCategory(hand)}, ${trueAction}${shifted ? `, shifted from ${balancedActions[index]} in Balanced` : ""}`
                        }
                        aria-pressed={isTrainer ? Boolean(quizRes) : isSelected}
                        tabIndex={selected === hand || isTarget ? 0 : -1}
                        data-testid={`range-cell-${hand}`}
                        onClick={() => {
                          if (isMatrixQuiz) {
                            handleMatrixCellTap(hand);
                          } else if (isHandsQuiz) {
                            if (quizRes) {
                              setSelected(hand);
                              setLastResult(quizRes);
                            }
                          } else {
                            setSelected(hand);
                          }
                        }}
                        onKeyDown={(event) => navigate(event, index)}
                      >
                        {hand}
                        <span className="range-cell-action" aria-hidden="true">
                          {quizRes
                            ? quizRes.correct
                              ? "✓"
                              : "✕"
                            : showColor
                              ? trueAction[0]
                              : isTarget
                                ? "?"
                                : ""}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <p className="range-reading-tip" id="range-reading-tip">
              <MousePointer2 size={13} />{" "}
              {isMatrixQuiz
                ? `Tap any cell to test if it is a ${activeBrush} from ${seatLabel}. Pairs run diagonally; suited above, offsuit below.`
                : isHandsQuiz
                  ? "Unanswered cells stay hidden until you commit. Answered cells light up with your result."
                  : `Tap a hand to explore. Pairs run diagonally; suited above, offsuit below. Use arrow keys to move.${shift?.shiftedHands ? " A corner dot marks a change from Balanced." : ""}`}
            </p>
          </div>

          <aside
            ref={coach}
            tabIndex={-1}
            className="range-coach"
            aria-label={
              isTrainer
                ? "Range Trainer quiz panel"
                : "Hand recommendation and position coach"
            }
            aria-live="polite"
            aria-atomic="true"
          >
            {isHandsQuiz ? (
              quizComplete ? (
                <div className="range-quiz-complete" data-testid="range-quiz-complete">
                  <p className="eyebrow">ROUND COMPLETE</p>
                  <h3>
                    {handsRoundCorrect}/{quizDeck.length} <em>correct.</em>
                  </h3>
                  <p className="range-explanation">
                    You scored{" "}
                    <strong>
                      {rangeAccuracyLabel(quizDeck.length, handsRoundCorrect)}
                    </strong>{" "}
                    from <strong>{seatLabel}</strong> (
                    {spot.scenario === "open" ? "Open Raise" : `vs ${spot.opener} open`}
                    ). Your accuracy is saved to River’s Daily Streak and Leak Tracker.
                  </p>
                  <button
                    type="button"
                    className="primary-button range-quiz-next-btn"
                    onClick={handleNewHandsRound}
                    data-testid="range-quiz-restart"
                  >
                    <RotateCcw size={15} /> New {RANGE_QUIZ_HAND_COUNT}-hand round
                  </button>
                </div>
              ) : targetHand ? (
                <div className="range-quiz-panel" data-testid="range-quiz-panel">
                  <p className="eyebrow">
                    QUIZ HAND {quizIndex + 1} OF {quizDeck.length} · {seatLabel}
                  </p>
                  <div className="range-hand-title">
                    <h3 data-testid="range-quiz-hand">{targetHand}</h3>
                    {currentHandResult && (
                      <span
                        className={`range-action-badge range-${currentHandResult.expected.toLowerCase()}`}
                      >
                        {currentHandResult.expected}
                      </span>
                    )}
                  </div>
                  <p className="range-category">
                    {handCategory(targetHand)}{" "}
                    <span>· {comboCount(targetHand)} combinations</span>
                  </p>
                  <p className="range-quiz-prompt">
                    {spot.scenario === "open"
                      ? `Action folds to you in ${seatLabel}. What’s your play?`
                      : `${spot.opener} opens 2.5 BB. You are in ${seatLabel}. What’s your play?`}
                  </p>

                  <div className="range-quiz-actions">
                    {availActions.map((act) => {
                      const picked = currentHandResult?.guess === act;
                      const isCorrectAct = currentHandResult?.expected === act;
                      return (
                        <button
                          key={act}
                          type="button"
                          className={`range-quiz-btn ${picked ? "picked" : ""} ${currentHandResult && isCorrectAct ? "expected" : ""}`}
                          disabled={Boolean(currentHandResult)}
                          onClick={() => handleHandGuess(act)}
                          data-testid={`range-guess-${act.toLowerCase()}`}
                        >
                          {currentHandResult && isCorrectAct && <Check size={15} />}
                          {act}
                          {act === "Raise" && spot.scenario === "facing" && (
                            <small>3-bet</small>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {currentHandResult && (
                    <div
                      className={`range-quiz-feedback ${currentHandResult.correct ? "correct" : "wrong"}`}
                      data-testid="range-quiz-feedback"
                    >
                      <div className="range-quiz-feedback-head">
                        {currentHandResult.correct ? (
                          <CheckCircle2 size={16} />
                        ) : (
                          <X size={16} />
                        )}
                        <strong>
                          {currentHandResult.correct
                            ? "Spot on!"
                            : `Expected ${currentHandResult.expected}`}
                        </strong>
                      </div>
                      <p>{currentHandResult.explanation}</p>
                      <button
                        type="button"
                        className="primary-button range-quiz-next-btn"
                        onClick={handleNextQuizHand}
                        data-testid="range-quiz-next"
                      >
                        {quizIndex + 1 >= quizDeck.length
                          ? "See round summary"
                          : "Next hand"}{" "}
                        <ArrowRight size={15} />
                      </button>
                    </div>
                  )}
                </div>
              ) : null
            ) : isMatrixQuiz ? (
              <div className="range-quiz-panel" data-testid="range-matrix-coach">
                <p className="eyebrow">MATRIX TAP TRAINER · {seatLabel}</p>
                {lastResult ? (
                  <>
                    <div className="range-hand-title">
                      <h3>{lastResult.hand}</h3>
                      <span
                        className={`range-action-badge range-${lastResult.expected.toLowerCase()}`}
                      >
                        {lastResult.expected}
                      </span>
                    </div>
                    <div
                      className={`range-quiz-feedback ${lastResult.correct ? "correct" : "wrong"}`}
                      data-testid="range-matrix-feedback"
                    >
                      <div className="range-quiz-feedback-head">
                        {lastResult.correct ? (
                          <CheckCircle2 size={16} />
                        ) : (
                          <X size={16} />
                        )}
                        <strong>
                          {lastResult.correct
                            ? `Correct — ${lastResult.hand} is a ${lastResult.expected}`
                            : `You tapped ${lastResult.guess} · Expected ${lastResult.expected}`}
                        </strong>
                      </div>
                      <p>{lastResult.explanation}</p>
                    </div>
                  </>
                ) : (
                  <>
                    <h3 className="range-matrix-intro-title">
                      Paint your <em>{activeBrush.toLowerCase()}</em> range.
                    </h3>
                    <p className="range-explanation">
                      Tap cells directly on the 13×13 grid to test which hands
                      belong in your <strong>{activeBrush}</strong> range from{" "}
                      <strong>{seatLabel}</strong>. Test 5+ hands to log today’s
                      Daily Streak.
                    </p>
                  </>
                )}
                <div className="range-position-coach">
                  <p className="eyebrow">THE POSITION COACH</p>
                  <div className="range-seat">
                    <span>{seatLabel}</span>
                    <h3>
                      {spot.size === 2 && spot.position === "SB"
                        ? "Small blind / Button"
                        : info.name}
                    </h3>
                  </div>
                  <p>
                    {spot.size === 2 && spot.position === "SB"
                      ? "You act first preflop, but last after the flop. With only one opponent, open much wider than at a full table."
                      : info.tip}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="range-hand-detail">
                  <p className="eyebrow">YOUR SELECTED HAND</p>
                  <div className="range-hand-title">
                    <h3>{selected}</h3>
                    <span
                      className={`range-action-badge range-${action.toLowerCase()}`}
                    >
                      {action === "Raise" && <ArrowUpRight size={15} />}
                      {action}
                      {action === "Raise" && spot.scenario === "facing"
                        ? " · 3-bet"
                        : ""}
                    </span>
                  </div>
                  <p className="range-category">
                    {handCategory(selected)}{" "}
                    <span>· {comboCount(selected)} combinations</span>
                  </p>
                  <p className="range-explanation">
                    {handExplanation(selected, spot, activeTendency)}
                  </p>
                  {loadCombo && (
                    <button type="button" className="range-load-combo" onClick={loadCombo}>
                      Load {selected} into Live Table
                    </button>
                  )}
                </div>
                <div className="range-position-coach">
                  <p className="eyebrow">THE POSITION COACH</p>
                  <div className="range-seat">
                    <span>{seatLabel}</span>
                    <h3>
                      {spot.size === 2 && spot.position === "SB"
                        ? "Small blind / Button"
                        : info.name}
                    </h3>
                  </div>
                  <p>
                    {spot.size === 2 && spot.position === "SB"
                      ? "You act first preflop, but last after the flop. With only one opponent, open much wider than at a full table."
                      : info.tip}
                  </p>
                </div>
                <p className="range-coach-footnote">
                  Better starting hands are a habit.
                  <br />
                  <em>Position is your edge.</em>
                </p>
                <button
                  type="button"
                  className="range-back-to-chart"
                  onClick={() => focusCell(HAND_CLASSES.indexOf(selected), "center")}
                >
                  Back to selected hand
                </button>
              </>
            )}
          </aside>
        </div>

        <details className="range-method">
          <summary>What this chart assumes</summary>
          <p>
            Authored study presets for 100 BB no-limit Hold’em cash games, no
            ante, no rake and no limpers. Open Raise uses a raise-or-fold plan.
            Facing an Open assumes one 2.5 BB raise with no callers; Raise means
            a 3-bet, not an all-in. SB uses a simplified 3-bet-or-fold defense.
            Percentages count the 1,326 possible card combinations (pairs: 6,
            suited: 4, offsuit: 12), not just colored cells.
          </p>
          <p>
            These are simplified pure-action starting points, not GTO charts or
            solver frequencies, and are separate from the table advisor. They
            omit mixed strategies, squeezes, stack-size adjustments and
            tournament ICM. Adjust to the actual opener, sizing and table; a
            chart does not guarantee profit.
          </p>
        </details>
      </div>
    </section>
  );
}
