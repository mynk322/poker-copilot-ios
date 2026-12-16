import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { ArrowUpRight, MousePointer2, Spade } from "lucide-react";
import { RANKS } from "./types";
import {
  availableOpeners, availablePositions, comboCount, HAND_CLASSES, handCategory,
  handExplanation, normalizeSpot, POSITIONS, POSITION_INFO, recommendHand,
} from "./preflop";
import type { RangeAction, RangeSpot, TableSize } from "./preflop";
import "./preflop.css";

const ACTIONS: RangeAction[] = ["Raise", "Call", "Fold"];
export function PreflopChart() {
  const [spot, setSpot] = useState<RangeSpot>({ size: 6, position: "BTN", scenario: "open", opener: "CO" });
  const [selected, setSelected] = useState("AKs");
  const [largeCells, setLargeCells] = useState(() => window.matchMedia('(max-width: 600px)').matches);
  const coach = useRef<HTMLElement>(null);
  const selectionSummary = useRef<HTMLDivElement>(null);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const updateSpot = (patch: Partial<RangeSpot>) => setSpot(previous => normalizeSpot({ ...previous, ...patch }));
  const positions = availablePositions(spot.size, spot.scenario);
  const actions = HAND_CLASSES.map(hand => recommendHand(hand, spot));
  const counts = Object.fromEntries(ACTIONS.map(action => [action, HAND_CLASSES.reduce((sum, hand, index) => sum + (actions[index] === action ? comboCount(hand) : 0), 0)])) as Record<RangeAction, number>;
  const action = recommendHand(selected, spot);
  const info = POSITION_INFO[spot.position];
  const seatLabel = spot.size === 2 && spot.position === "SB" ? "SB / BTN" : spot.position;

  const focusCell = (index: number, block: ScrollLogicalPosition = 'nearest') => {
    const cell = cells.current[index];
    if (!cell) return;
    cell.focus({ preventScroll: true });
    cell.scrollIntoView({ block, inline: 'nearest' });
    // Native scrolling ignores the summary above and fixed phone navigation below.
    const summary = selectionSummary.current;
    const navigation = document.querySelector<HTMLElement>('.mobile-nav');
    const visibleTop = summary?.offsetHeight ? Math.max(8, summary.getBoundingClientRect().bottom + 8) : 8;
    const visibleBottom = (navigation?.offsetHeight ? navigation.getBoundingClientRect().top : window.innerHeight) - 8;
    const rect = cell.getBoundingClientRect();
    const offset = rect.top < visibleTop ? rect.top - visibleTop
      : rect.bottom > visibleBottom ? rect.bottom - visibleBottom : 0;
    if (offset) window.scrollBy(0, offset);
  };

  const navigate = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const row = Math.floor(index / 13), col = index % 13;
    const next = event.key === "ArrowRight" ? row * 13 + (col + 1) % 13
      : event.key === "ArrowLeft" ? row * 13 + (col + 12) % 13
      : event.key === "ArrowDown" ? ((row + 1) % 13) * 13 + col
      : event.key === "ArrowUp" ? ((row + 12) % 13) * 13 + col
      : event.key === "Home" ? event.ctrlKey ? 0 : row * 13
      : event.key === "End" ? event.ctrlKey ? 168 : row * 13 + 12 : null;
    if (next === null) return;
    event.preventDefault();
    setSelected(HAND_CLASSES[next]);
    focusCell(next);
  };

  return <section className="preflop-study" aria-labelledby="preflop-title">
    <div className="range-section-heading">
      <div><p className="eyebrow">THE FIRST DECISION</p><h2 id="preflop-title">A stronger starting point<span>.</span></h2><p>Find your seat. Know your range. Play with a plan.</p></div>
      <span className="range-study-badge"><Spade size={13} /> PREFLOP LAB</span>
    </div>
    <div className="range-workbench">
      <div className="range-controls">
        <fieldset className="range-control"><legend>Table size</legend><div className="range-segmented">{([2, 6, 9] as TableSize[]).map(size => <button type="button" key={size} aria-pressed={spot.size === size} onClick={() => updateSpot({ size })}>{size === 2 ? "Heads-Up" : `${size}-Max`}</button>)}</div></fieldset>
        <fieldset className="range-control range-scenario"><legend>Your situation</legend><div className="range-segmented">{([['open', 'Open Raise'], ['facing', 'Facing an Open']] as const).map(([scenario, label]) => <button type="button" key={scenario} aria-pressed={spot.scenario === scenario} onClick={() => updateSpot({ scenario })}>{label}</button>)}</div></fieldset>
      </div>
      <div className="range-position-bar">
        <fieldset className="range-control"><legend>Your position</legend><div className="range-positions">{POSITIONS.map(position => <button type="button" key={position} aria-pressed={spot.position === position} disabled={!positions.includes(position)} title={spot.size === 2 && position === "SB" ? "Small blind / Button" : POSITION_INFO[position].name} onClick={() => updateSpot({ position })}>{spot.size === 2 && position === "SB" ? "SB / BTN" : position}</button>)}</div></fieldset>
        {spot.scenario === "facing" && <label className="range-opener">Opened by<select value={spot.opener} onChange={event => updateSpot({ opener: event.target.value as RangeSpot['opener'] })}>{availableOpeners(spot.size, spot.position).map(position => <option key={position} value={position}>{position === 'SB' && spot.size === 2 ? 'SB / BTN' : position}</option>)}</select></label>}
      </div>
      <p className="range-context">{spot.size === 2 ? "Heads-up: the button posts the small blind and acts first preflop." : spot.scenario === "open" ? "Everyone before you has folded. BB gets a walk, so has no first-in range." : "One earlier player opens; everyone else folds. UTG acts first and cannot face an open."}{spot.size === 9 && " Six reference positions shown; UTG+1, UTG+2 and LJ are not charted."}</p>
      <div className="range-content">
        <div className="range-matrix-panel">
          <div className="range-matrix-heading"><h3>{seatLabel} <span>· {spot.scenario === "open" ? "first in" : `vs ${spot.opener} open`}</span></h3><span>169 starting hands</span></div>
          <div className="range-legend" aria-label="Range breakdown by card combinations">{ACTIONS.map(item => <span key={item}><i className={`range-dot range-${item.toLowerCase()}`} /><strong>{item}</strong><span>{(counts[item] / 1326 * 100).toFixed(1)}%</span></span>)}</div>
          <div className="range-view-controls"><button type="button" aria-pressed={largeCells} onClick={() => setLargeCells(value => !value)}>{largeCells ? 'Fit whole chart' : 'Larger cells'}</button><span>{largeCells ? 'Scroll sideways to explore all hands.' : 'Whole-chart overview. Enlarge for easier tapping.'}</span></div>
          <div ref={selectionSummary} className="range-selection-summary" aria-live="polite"><strong>{selected}</strong><span className={`range-action-badge range-${action.toLowerCase()}`}>{action}</span><button type="button" onClick={() => { coach.current?.focus({ preventScroll: true }); coach.current?.scrollIntoView({ block: 'start' }); }}>Hand & position <ArrowUpRight size={14} /></button></div>
          <div className={`range-scroll ${largeCells ? 'large-cells' : ''}`} role="region" aria-label="Starting hand chart; scroll horizontally when enlarged" tabIndex={0}>
            <div className="range-rank-labels" aria-hidden="true"><span />{RANKS.map(rank => <span key={rank}>{rank}</span>)}</div>
            <div className="range-matrix-wrap"><div className="range-side-labels" aria-hidden="true">{RANKS.map(rank => <span key={rank}>{rank}</span>)}</div>
              <div className="range-matrix" role="group" aria-label="13 by 13 starting hand chart" aria-describedby="range-reading-tip">{HAND_CLASSES.map((hand, index) => <button
                type="button" key={hand} ref={element => { cells.current[index] = element; }}
                className={`range-cell range-${actions[index].toLowerCase()} ${hand.length === 2 ? 'range-pair' : ''} ${selected === hand ? 'range-selected' : ''}`}
                aria-label={`${hand}, ${handCategory(hand)}, ${actions[index]}`} aria-pressed={selected === hand}
                tabIndex={selected === hand ? 0 : -1} onClick={() => setSelected(hand)} onKeyDown={event => navigate(event, index)}
              >{hand}<span className="range-cell-action" aria-hidden="true">{actions[index][0]}</span></button>)}</div>
            </div>
          </div>
          <p className="range-reading-tip" id="range-reading-tip"><MousePointer2 size={13} /> Tap a hand to explore. Pairs run diagonally; suited above, offsuit below. Use arrow keys to move.</p>
        </div>
        <aside ref={coach} tabIndex={-1} className="range-coach" aria-label="Hand recommendation and position coach" aria-live="polite" aria-atomic="true">
          <div className="range-hand-detail"><p className="eyebrow">YOUR SELECTED HAND</p><div className="range-hand-title"><h3>{selected}</h3><span className={`range-action-badge range-${action.toLowerCase()}`}>{action === "Raise" && <ArrowUpRight size={15} />}{action}{action === "Raise" && spot.scenario === "facing" ? " · 3-bet" : ""}</span></div><p className="range-category">{handCategory(selected)} <span>· {comboCount(selected)} combinations</span></p><p className="range-explanation">{handExplanation(selected, spot)}</p></div>
          <div className="range-position-coach"><p className="eyebrow">THE POSITION COACH</p><div className="range-seat"><span>{seatLabel}</span><h3>{spot.size === 2 && spot.position === "SB" ? "Small blind / Button" : info.name}</h3></div><p>{spot.size === 2 && spot.position === "SB" ? "You act first preflop, but last after the flop. With only one opponent, open much wider than at a full table." : info.tip}</p></div>
          <p className="range-coach-footnote">Better starting hands are a habit.<br /><em>Position is your edge.</em></p>
          <button type="button" className="range-back-to-chart" onClick={() => focusCell(HAND_CLASSES.indexOf(selected), 'center')}>Back to selected hand</button>
        </aside>
      </div>
      <details className="range-method"><summary>What this chart assumes</summary><p>Authored study presets for 100 BB no-limit Hold’em cash games, no ante, no rake and no limpers. Open Raise uses a raise-or-fold plan. Facing an Open assumes one 2.5 BB raise with no callers; Raise means a 3-bet, not an all-in. SB uses a simplified 3-bet-or-fold defense. Percentages count the 1,326 possible card combinations (pairs: 6, suited: 4, offsuit: 12), not just colored cells.</p><p>These are simplified pure-action starting points, not GTO charts or solver frequencies, and are separate from the table advisor. They omit mixed strategies, squeezes, stack-size adjustments and tournament ICM. Adjust to the actual opener, sizing and table; a chart does not guarantee profit.</p></details>
    </div>
  </section>;
}
