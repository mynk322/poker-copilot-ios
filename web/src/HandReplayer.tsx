import { useEffect, useId, useMemo, useRef, useState } from "react";
import { LoaderCircle, SlidersHorizontal, Sparkles } from "lucide-react";
import { PlayingCard } from "./components";
import { replaySwings } from "./hand-replay";
import type { ReplayResult } from "./hand-replay";
import { replayTimeline } from "./replay-draft";
import { spotURL } from "./spots";
import { ShareSpot } from "./SpotTrainer";
import { BOARD_COUNT, money, STREETS } from "./types";
import type { SavedHand } from "./types";
import { WhatIfExplorer } from "./WhatIfExplorer";
import "./hand-replay.css";

const equity = (value: number) => `${(value * 100).toFixed(1)}%`;

function useReplayResults(spots: ReturnType<typeof replayTimeline>) {
  const [response, setResponse] = useState<{ spots: typeof spots; results: (ReplayResult | undefined)[] }>();
  useEffect(() => {
    let worker: Worker | undefined;
    const fail = () => setResponse(current => ({
      spots,
      results: spots.map((_, street) => (current?.spots === spots && current.results[street]) ||
        { error: "Analysis could not load. Close and reopen the replayer to retry." }),
    }));
    try {
      worker = new Worker(new URL("./hand-replay.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<{ street: number; result: ReplayResult }>) => setResponse(current => {
        const results = spots.map((_, street) => street === data.street ? data.result :
          current?.spots === spots ? current.results[street] : undefined);
        return { spots, results };
      });
      worker.onerror = fail;
      spots.forEach(({ table }, street) => worker!.postMessage({ table, street }));
    } catch { fail(); }
    return () => worker?.terminate();
  }, [spots]);
  return response?.spots === spots ? response.results : [];
}

export function HandReplayer({ hand }: { hand: SavedHand }) {
  const id = useId();
  const spots = useMemo(() => replayTimeline(hand.table, hand.earlierStreets, hand.streetConfirmed),
    [hand.table, hand.earlierStreets, hand.streetConfirmed]);
  const [selectedStreet, setSelectedStreet] = useState(0);
  const [exploring, setExploring] = useState(false);
  const explorer = useRef<HTMLDivElement>(null);
  const street = Math.min(selectedStreet, spots.length - 1);
  const { table, estimated } = spots[street];
  const results = useReplayResults(spots);
  const { swings, biggest } = replaySwings(results);
  const allDone = spots.every((_, index) => !!results[index]);
  const swing = swings[street], decision = results[street]?.decision, error = results[street]?.error;
  const board = table.board.slice(0, BOARD_COUNT[street]);
  const canShare = useMemo(() => {
    try { spotURL(table); return true; }
    catch { return false; }
  }, [table]);
  useEffect(() => {
    if (!exploring) return;
    explorer.current?.focus({ preventScroll: true });
    explorer.current?.scrollIntoView({ block: "start" });
  }, [exploring]);
  const select = (next: number) => {
    if (next === street) return;
    setSelectedStreet(next);
    setExploring(false);
  };
  const signed = (value: number, format: (abs: number) => string) =>
    `${value < 0 ? "−" : "+"}${format(Math.abs(value))}`;
  const equityPeak = allDone ? biggest.equity : undefined;
  const evPeak = allDone ? biggest.ev : undefined;
  const highlight = (index: number) => index === equityPeak && index === evPeak ? "Biggest equity & EV swing"
    : index === equityPeak ? "Biggest equity swing" : index === evPeak ? "Biggest EV swing" : "";

  return <section className="hand-replayer" aria-labelledby={`${id}-title`}>
    <header className="replay-header">
      <p className="eyebrow"><Sparkles size={14} aria-hidden="true" /> HAND REPLAYER</p>
      <h2 id={`${id}-title`}>Equity &amp; EV timeline</h2>
      <p>Step through the hand to see where the decision changed.</p>
    </header>
    <div className="replay-timeline" role="group" aria-label="Replay streets">
      {spots.map((_, index) => {
        const result = results[index]?.decision;
        const peak = highlight(index);
        return <button key={index} type="button" aria-pressed={street === index}
          className={peak ? "replay-peak" : ""} onClick={() => select(index)}>
          <strong>{STREETS[index]}</strong>
          {result && <span>{equity(result.equity)}</span>}
          {peak && <span className="sr-only">, {peak}</span>}
        </button>;
      })}
    </div>
    {spots.length > 1 && <input className="replay-scrubber" type="range" min={0} max={spots.length - 1}
      step={1} value={street} aria-label="Replay street" aria-valuetext={STREETS[street]}
      onChange={event => select(+event.target.value)} />}
    {(equityPeak !== undefined || evPeak !== undefined) && <div className="replay-highlights">
      {[...new Set([equityPeak, evPeak])].map(index => index !== undefined &&
        <button type="button" key={index} onClick={() => select(index)}>
          <Sparkles size={14} aria-hidden="true" /> {highlight(index)} · {STREETS[index]}
        </button>)}
    </div>}
    <div className="replay-layout">
      <div className="replay-felt">
        <div>
          <p className="eyebrow">{STREETS[street]} board</p>
          {board.length ? <div className="replay-cards" role="group" aria-label={`${STREETS[street]} board`}>
            {board.map((card, i) => <PlayingCard key={i} card={card} small disabled />)}
          </div> : <p>No community cards yet.</p>}
        </div>
        <div>
          <p className="eyebrow">Your hand</p>
          <div className="replay-cards" role="group" aria-label="Your hole cards">
            {table.hero.map((card, i) => <PlayingCard key={i} card={card} small disabled />)}
          </div>
        </div>
      </div>
      <div className="replay-decision" aria-live="polite">
        <h3>{estimated ? "Estimated context" : "Recorded context"}</h3>
        {estimated && <p>No confirmed context for this street. Uses the saved pot, stacks and opponents without unconfirmed or later-street wagers and ranges.</p>}
        {!estimated && !table.bettingConfirmed && <p>Betting context was not confirmed.</p>}
        <dl className="replay-metrics">
          <div><dt>Pot</dt><dd>{money(table, table.pot)}</dd></div>
          <div><dt>Stack</dt><dd>{money(table, table.stack)}</dd></div>
          <div><dt>To call</dt><dd>{money(table, table.toCall)}</dd></div>
        </dl>
        {decision ? <div className="replay-advice">
          <p className="eyebrow">River’s recommendation</p>
          <strong>{decision.action}{decision.amount > 0 && ` · ${money(table, decision.amount)} extra`}</strong>
          <dl className="replay-metrics">
            <div><dt>Equity</dt><dd>{equity(decision.equity)}</dd></div>
            <div><dt>Continue EV</dt><dd>{money(table, decision.ev)}</dd></div>
          </dl>
          {swing && <dl className="replay-swing">
            <div><dt>Equity change</dt><dd>{signed(swing.equity * 100, value => `${value.toFixed(1)} pp`)}</dd></div>
            <div><dt>EV change</dt><dd>{signed(swing.ev, value => money(table, value))}</dd></div>
          </dl>}
        </div> : <p className="replay-advice">{error ||
          <><LoaderCircle size={14} className="spin" aria-hidden="true" /> Analyzing streets…</>}</p>}
      </div>
    </div>
    <div className="replay-actions">
      <button type="button" className="secondary-button" aria-expanded={exploring} aria-controls={`${id}-explorer`}
        onClick={() => setExploring(!exploring)}>
        <SlidersHorizontal size={16} aria-hidden="true" /> {exploring ? "Close What if?" : "What if?"}
      </button>
      {canShare ? <>
        <ShareSpot key={street} table={table} linkOnly />
        <ShareSpot key={`challenge-${street}`} table={table} hand={hand} estimated={estimated} linkOnly />
      </> : <p>Sharing needs a playable decision.</p>}
    </div>
    <p className="replay-caveat">Continue EV estimates a call or check followed by showdown with no future betting. Swings compare adjacent streets, not money won or lost.</p>
    <div id={`${id}-explorer`} ref={explorer} tabIndex={-1} hidden={!exploring} className="replay-explorer">
      {exploring && <WhatIfExplorer key={street} table={table} context="saved hand" />}
    </div>
  </section>;
}
