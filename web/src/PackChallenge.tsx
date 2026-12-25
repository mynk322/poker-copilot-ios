import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, LoaderCircle, Sparkles, Trophy } from 'lucide-react';
import { normalizedTable } from './betting';
import { PlayingCard } from './components';
import { scorePackMatch, scorePackSpot } from './pack';
import type { PackAnalysis, PackSpot, PackSpots, SharedPack } from './pack';
import { canAssumeRiverRanges } from './spot-analysis';
import { assumeMissingRiverBettingRanges, compareChoices, spotAssumptions } from './spots';
import type { Choice } from './spots';
import { useSpotAnalysis } from './SpotTrainer';
import { BOARD_COUNT, STREETS, money } from './types';

type Round = { choice: Choice; data: PackAnalysis | null };
type Reveal = NonNullable<ReturnType<typeof scorePackSpot>>;

function senderPlay(table: PackSpot['table'], actual?: PackSpot['actual']) {
  if (!actual) return 'Not recorded';
  const action = actual.action === 'raise' && table.toCall === 0 ? 'bet' : actual.action;
  const label = action[0].toUpperCase() + action.slice(1);
  return actual.amount === undefined ? label : `${label} · ${money(table, actual.amount)}${action === 'raise' ? ' total' : ''}`;
}

function challengerPlay(table: PackSpot['table'], reveal: Reveal) {
  const label = compareChoices(table).find(pick => pick.choice === reveal.choice)?.label;
  return reveal.raiseTo === undefined ? label : `${label} · ${money(table, reveal.raiseTo)} total`;
}

const signed = (value: number, format: (positive: number) => string) =>
  `${value < -0.005 ? '−' : value > 0.005 ? '+' : ''}${format(Math.abs(value))}`;

function PackRound({ spots, index, onAdvance }: { spots: PackSpots; index: number; onAdvance: (round: Round) => void }) {
  const spot = spots[index];
  const [choice, setChoice] = useState<Choice>();
  const [uniform, setUniform] = useState(false);
  const baseTable = useMemo(() => normalizedTable(spot.table), [spot]);
  const table = useMemo(() => uniform ? assumeMissingRiverBettingRanges(baseTable) : baseTable, [baseTable, uniform]);
  const { data, error, retry } = useSpotAnalysis(table);
  const reveal = scorePackSpot({ ...spot, table }, choice, data);
  const needsRanges = canAssumeRiverRanges(table, error);
  const progress = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLElement>(null);
  useEffect(() => { if (index > 0) progress.current?.focus(); }, [index]);
  useEffect(() => { if (choice) feedback.current?.focus(); }, [choice]);
  const delta = (value: number | null) => value === null ? 'Not modeled' : signed(value, n => money(table, n));
  return <>
    <div ref={progress} tabIndex={-1} className="drill-progress">
      <strong>Spot {index + 1} of 3</strong>
      <div aria-hidden="true">{spots.map((_, i) => <span key={i} className={i < index ? 'done' : i === index ? 'current' : ''} />)}</div>
    </div>
    <div className="challenge-layout">
      <section className="challenge-card" aria-label={`Spot ${index + 1} poker decision`}>
        <div className="challenge-topline"><span><Sparkles size={15} /> FRIEND CHALLENGE</span><span>{STREETS[table.street]} · {table.players.filter(player => player.active).length + 1} players</span></div>
        <div className="challenge-felt">
          <p className="eyebrow">THE BOARD</p>
          <div className="challenge-board">{table.street === 0 ? <p className="preflop-label">The story starts preflop.</p> : table.board.slice(0, BOARD_COUNT[table.street]).map((card, i) => <PlayingCard key={i} card={card} small disabled />)}</div>
          <div className="challenge-pot"><span className="eyebrow">IN THE POT</span><strong>{money(table, table.pot)}</strong></div>
          <div className="challenge-hero"><span className="eyebrow">YOUR HAND</span><div>{table.hero.map((card, i) => <PlayingCard key={i} card={card} disabled />)}</div></div>
        </div>
        <div className="challenge-amounts">
          <div><span>TO CALL</span><strong>{money(table, table.toCall)}</strong></div>
          <div><span>YOUR STACK</span><strong>{money(table, table.stack)}</strong></div>
          <div><span>BLINDS</span><strong>{money(table, table.smallBlind)} / {money(table, table.bigBlind)}</strong></div>
        </div>
        <div className="challenge-pick">
          <p>{choice ? 'Your decision is in.' : 'What’s your move?'}</p>
          <div className="choice-buttons">{compareChoices(table).map(pick => <button key={pick.choice}
            className={choice === pick.choice ? 'selected' : ''} disabled={!!choice || !pick.available}
            onClick={() => setChoice(pick.choice)}>
            {pick.label}{pick.available && pick.amount > 0 && <small>{money(table, pick.amount + (pick.choice === 'Raise' ? table.committed || 0 : 0))}{pick.choice === 'Raise' ? ' total' : ''}</small>}
          </button>)}</div>
          {!choice && <small>Choose first. River’s EV and your friend’s play stay hidden.</small>}
        </div>
      </section>
      <aside ref={feedback} tabIndex={-1} className={`challenge-insight ${reveal ? 'revealed' : ''}`} aria-label="Spot feedback">
        {!reveal ? <>
          <p className="eyebrow">THREE HANDS. THREE DECISIONS.</p>
          <h2>Play it <em>your way.</em></h2>
          <p>Lock in a decision on each hand. After three spots, see how your plays stack up.</p>
        </> : <>
          <section className="beat-my-spot-result">
            <p className="eyebrow">HEAD TO HEAD</p>
            <h3>{reveal.data ? `River would ${reveal.data.analysis.action.toLowerCase()}.` : 'Your pick is locked.'}</h3>
            <dl>
              <div><dt>Your play</dt><dd>{challengerPlay(table, reveal)}</dd></div>
              <div><dt>Sender’s play</dt><dd>{senderPlay(table, reveal.actual)}</dd></div>
              <div><dt>Your EV vs River</dt><dd>{delta(reveal.riverDelta)}</dd></div>
              <div><dt>Your EV vs sender</dt><dd>{delta(reveal.senderDelta)}</dd></div>
            </dl>
            {reveal.data && <p>{reveal.data.analysis.reason}</p>}
          </section>
          {!reveal.data && !error && <p className="challenge-loading" role="status"><LoaderCircle className="spin" size={16} /> Dealing with the numbers…</p>}
          {error && <div className="challenge-error" role="alert">
            <p>{needsRanges ? 'This river spot needs betting ranges before it can be scored.' : error}</p>
            {needsRanges ? <button className="secondary-button" onClick={() => setUniform(true)}>Use uniform ranges for missing reads</button> :
              <button className="text-button" onClick={retry}>Retry analysis</button>}
          </div>}
          {reveal.data && <>
            <div className="ev-heading"><strong>Compare the plays</strong><span>Estimated EV</span></div>
            <div className="ev-comparison">{reveal.data.choices.map(pick => <div key={pick.choice} className={pick.choice === reveal.riverChoice ? 'river-choice' : ''}>
              <span>{pick.label}{pick.choice === 'Raise' && pick.available && ` · ${money(table, pick.amount + (table.committed || 0))} total`}</span>
              <strong>{pick.available ? delta(pick.ev) : 'Not available'}</strong>
            </div>)}</div>
            <p className="ev-caveat">EV is a showdown-only estimate. Raise EV assumes active opponents all call; it does not model fold equity or future bets.</p>
            <p className="spot-assumptions">{spotAssumptions(table)}</p>
          </>}
          {(reveal.data || error) && <button className="primary-button next-spot" onClick={() => onAdvance({ choice: reveal.choice, data: reveal.data })}>
            {index === 2 ? 'See scorecard' : 'Next spot'} <ArrowRight size={17} />
          </button>}
        </>}
      </aside>
    </div>
  </>;
}

function PackScorecard({ spots, rounds, onRematch }: { spots: PackSpots; rounds: Round[]; onRematch: () => void }) {
  const { reveals, scorecard } = scorePackMatch(spots, rounds.map(round => round.choice), rounds.map(round => round.data));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  if (!scorecard) return null;
  const total = (value: typeof scorecard.river) => value
    ? <>{signed(value.bigBlinds, n => `${n.toFixed(2)} BB`)} <small>{value.count} of 3 spots comparable</small></>
    : <>Not modeled <small>No comparable spots</small></>;
  return <section className="pack-scorecard" aria-labelledby="pack-score-title">
    <p className="eyebrow"><Trophy size={16} /> MATCH COMPLETE</p>
    <h2 id="pack-score-title" ref={heading} tabIndex={-1}>Your three-hand scorecard</h2>
    <dl className="pack-totals">
      <div><dt>Matched River</dt><dd>{scorecard.score} / 3 <small>{scorecard.analyzed < 3 ? `${scorecard.analyzed} of 3 spots analyzed` : 'Decisions matched'}</small></dd></div>
      <div><dt>Total EV vs River</dt><dd>{total(scorecard.river)}</dd></div>
      <div><dt>Total EV vs sender</dt><dd>{total(scorecard.sender)}</dd></div>
    </dl>
    <ol className="pack-results">
      {reveals.map((reveal, i) => {
        if (!reveal) return null;
        const table = normalizedTable(spots[i].table);
        return <li key={i}>
          <div className="pack-result-hand">
            <span className="eyebrow">Spot {i + 1} · {STREETS[table.street]}{reveal.matchesRiver && <Check size={14} aria-label="Matched River" />}</span>
            <div className="pack-result-cards">
              {[...table.hero, ...table.board.slice(0, BOARD_COUNT[table.street])].map((card, j) => <PlayingCard key={j} card={card} small disabled />)}
            </div>
          </div>
          <dl><div><dt>You</dt><dd>{challengerPlay(table, reveal)}</dd></div>
            <div><dt>Sender</dt><dd>{senderPlay(table, reveal.actual)}</dd></div>
            <div><dt>River</dt><dd>{reveal.data?.analysis.action ?? 'Unavailable'}</dd></div></dl>
        </li>;
      })}
    </ol>
    <p className="help-text">EV deltas add up estimated value in big blinds, only where both plays can be modeled. River matches count the type of play, not the bet size.</p>
    <button className="primary-button" onClick={onRematch}>Send a Rematch Pack <ArrowRight size={17} /></button>
  </section>;
}

export function PackChallenge({ pack, onRematch, onTrain }: { pack: SharedPack; onRematch: () => void; onTrain: () => void }) {
  const [rounds, setRounds] = useState<Round[]>([]);
  if (!pack.spots) return <section className="spot-invalid">
    <p className="eyebrow">BEAT MY PACK</p><h1>This pack link needs a fix.</h1><p role="alert">{pack.error}</p>
    <button className="primary-button" onClick={onTrain}>Try the daily trainer <ArrowRight size={16} /></button>
  </section>;
  return <>
    <div className="page-title"><div><p className="eyebrow">THE THREE-HAND FRIEND CHALLENGE</p><h1>Beat My Pack<span>.</span></h1>
      <p className="page-subtitle">Play three spots, then compare your reads with your friend’s and River’s.</p></div></div>
    {rounds.length < 3 ? <PackRound key={rounds.length} spots={pack.spots} index={rounds.length} onAdvance={round => setRounds(previous => [...previous, round])} /> :
      <PackScorecard spots={pack.spots} rounds={rounds} onRematch={onRematch} />}
  </>;
}
