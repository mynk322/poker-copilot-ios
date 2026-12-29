import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Check, Copy, Download, Flame, LoaderCircle, Share2, Sparkles, Target, Trophy, Zap } from 'lucide-react';
import type { SavedHand, TableState } from './types';
import { BOARD_COUNT, STREETS, money } from './types';
import type { Analysis } from './engine';
import { PlayingCard } from './components';
import { AdBanner } from './AdBanner';
import { assumeMissingRiverBettingRanges, compareChoices, dailySpots, headToHead, localDay, readTrainer, recommendedChoice, revealSpot, savedChallengeURL, spotAssumptions, spotURL, trainerStats, writeTrainer, TRAINER_KEY } from './spots';
import type { Choice, ChoiceEV, SharedSpot, TrainerHistory } from './spots';
import type { LeakDrillEvaluation } from './leak-drills';
import type { LeakTarget } from './leak-finder';
import { combinedStudyStreak } from './quick-drill';
import type { SprintSummary } from './quick-drill';
import { QuickDrillSprint } from './QuickDrillSprint';
import { downloadCard, handCard } from './share-card';
import { canAssumeRiverRanges, canChooseSpot } from './spot-analysis';
import { normalizedTable } from './betting';
import { WhatIfExplorer } from './WhatIfExplorer';

export function ShareSpot({ table, linkOnly = false, hand, estimated = false }: {
  table: TableState; linkOnly?: boolean; hand?: SavedHand; estimated?: boolean;
}) {
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [fallback, setFallback] = useState('');
  const link = () => hand ? savedChallengeURL(hand, table, estimated) : spotURL(table);
  const share = async (mode: 'link' | 'image' | 'download') => {
    setMessage(''); setFallback('');
    try {
      const url = link();
      if (mode === 'link') {
        if (navigator.share) await navigator.share({ title: hand ? 'Beat My Spot — River' : 'What would you do? — River', text: 'Pick your play, then reveal River’s take.', url });
        else { await navigator.clipboard.writeText(url); setMessage('Challenge link copied.'); }
      } else {
        setBusy(true);
        const blob = await handCard(table), file = new File([blob], 'river-what-would-you-do.png', { type: 'image/png' });
        if (mode === 'image' && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'What would you do? — River', text: `Play this exact hand: ${url}` });
        else { downloadCard(blob); setMessage('Hand card downloaded. Share it with the challenge link.'); }
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      if (mode === 'link') {
        try { setFallback(link()); setMessage('Select and copy your challenge link below.'); }
        catch (e) { setMessage(e instanceof Error ? e.message : 'Complete the hand first.'); }
      } else setMessage(error instanceof Error ? error.message : 'Sharing failed. Try the link instead.');
    } finally { setBusy(false); }
  };
  return <div className="spot-sharing">
    <div className="spot-share-buttons">
      <button type="button" className="secondary-button" onClick={() => share('link')}><Share2 size={16} /> {hand ? 'Beat My Spot' : linkOnly ? 'Share Spot' : 'Share challenge'}</button>
      {!linkOnly && <>
        <button className="text-button" disabled={busy} onClick={() => share('image')}>{busy ? <LoaderCircle size={16} className="spin" /> : <Copy size={16} />} Share image</button>
        <button className="text-button" disabled={busy} onClick={() => share('download')}><Download size={16} /> Download card</button>
      </>}
    </div>
    {message && <p className="help-text" role="status">{message}</p>}
    {fallback && <label className="field"><span>Challenge link</span><input readOnly value={fallback} onFocus={e => e.target.select()} /></label>}
  </div>;
}

export function useSpotAnalysis(table: TableState) {
  const [data, setData] = useState<{ analysis: Analysis; choices: ChoiceEV[] } | null>(null);
  const [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    setData(null); setError('');
    let worker: Worker;
    try {
      worker = new Worker(new URL('./spot.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { if (data.error) setError(data.error); else setData(data); };
      worker.onerror = () => setError('Analysis could not load. Reconnect and retry; your choice is kept.');
      worker.postMessage({ table });
    } catch { setError('Analysis could not load. Reconnect and retry.'); }
    return () => worker?.terminate();
  }, [table, retry]);
  return { data, error, retry: () => setRetry(v => v + 1) };
}

function Challenge({ table: originalTable, choice, onChoose, onAdvisor, next, subtitle, explore = false, challenge, onTrain }: {
  table: TableState; choice?: Choice; onChoose: (choice: Choice, correct: boolean) => void;
  onAdvisor: (table: TableState) => void; next?: () => void; subtitle: string; explore?: boolean;
  challenge?: SharedSpot['challenge']; onTrain?: () => void;
}) {
  const [uniform, setUniform] = useState(false);
  const [raiseTo, setRaiseTo] = useState<number>();
  const baseTable = useMemo(() => normalizedTable(originalTable), [originalTable]);
  const table = useMemo(() => uniform ? assumeMissingRiverBettingRanges(baseTable) : baseTable, [baseTable, uniform]);
  const { data, error, retry } = useSpotAnalysis(table);
  const reveal = revealSpot(choice, data, challenge, raiseTo);
  const comparison = reveal?.challenge && headToHead(table, reveal);
  const explorerId = useId();
  const needsRiverRanges = canAssumeRiverRanges(table, error);
  const canChoose = canChooseSpot(table, !!data, error, !!challenge);
  const buttons = data?.choices || compareChoices(table);
  const selected = choice && buttons.find(c => c.choice === choice);
  const best = data && recommendedChoice(table, data.analysis);
  const separateRaise = raiseTo !== undefined && Math.abs(raiseTo - (table.committed || 0) - (buttons.find(c => c.choice === 'Raise')?.amount ?? 0)) >= 1e-6;
  const choose = (pick: ChoiceEV) => {
    if (challenge && pick.choice === 'Raise') setRaiseTo(pick.amount + (table.committed || 0));
    onChoose(pick.choice, pick.choice === best);
  };
  const feedback = useRef<HTMLElement>(null);
  const rangeError = useRef<HTMLDivElement>(null);
  const previousChoice = useRef(choice);
  useEffect(() => {
    if (choice && choice !== previousChoice.current && canChoose) {
      const target = data ? feedback.current : rangeError.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start' });
      previousChoice.current = choice;
    }
  }, [choice, data, canChoose]);
  const ev = (value: number) => `${value >= 0 ? '+' : '−'}${money(table, Math.abs(value))}`;
  return <div className="challenge-layout">
    <section className="challenge-card" aria-label="Poker spot challenge">
      <div className="challenge-topline"><span><Sparkles size={15} /> {subtitle}</span><span>{STREETS[table.street]} · {table.players.length + 1} players</span></div>
      <div className="challenge-felt">
        <p className="eyebrow">THE BOARD</p>
        <div className="challenge-board">{table.street === 0 ? <p className="preflop-label">The story starts preflop.</p> : table.board.slice(0, BOARD_COUNT[table.street]).map((c, i) => <PlayingCard key={i} card={c} small />)}</div>
        <div className="challenge-pot"><span className="eyebrow">IN THE POT</span><strong>{money(table, table.pot)}</strong></div>
        <div className="challenge-hero"><span className="eyebrow">YOUR HAND</span><div>{table.hero.map((c, i) => <PlayingCard key={i} card={c} />)}</div></div>
      </div>
      <div className="challenge-amounts"><div><span>TO CALL</span><strong>{money(table, table.toCall)}</strong></div><div><span>YOUR STACK</span><strong>{money(table, table.stack)}</strong></div><div><span>BLINDS</span><strong>{money(table, table.smallBlind)} / {money(table, table.bigBlind)}</strong></div></div>
      <div className="challenge-pick"><p>{choice ? 'Your decision is in.' : 'Trust your read. What’s your move?'}</p><div className="choice-buttons">{buttons.map(c => <button key={c.choice} className={`${choice === c.choice ? 'selected' : ''} ${choice && best === c.choice && !(separateRaise && c.choice === 'Raise') ? 'recommended' : ''}`} disabled={!!choice || !canChoose || !c.available} onClick={() => choose(c)}>{choice && best === c.choice && !(separateRaise && c.choice === 'Raise') && <Check size={16} />}{c.label}{c.amount > 0 && (choice || c.choice === 'Call') && <small>{money(table, c.choice === 'Raise' && raiseTo !== undefined ? raiseTo - (table.committed || 0) : c.amount)}</small>}</button>)}</div>{!choice && <small>Choose first. River’s recommendation stays hidden until you do.</small>}</div>
      {!data && !error && <p className="challenge-loading" role="status"><LoaderCircle className="spin" size={16} /> Dealing with the numbers…</p>}
      {error && <div ref={rangeError} tabIndex={-1} className="challenge-error" role="alert"><p>{needsRiverRanges ? 'This river spot has no explicit betting ranges. Make your choice first, then use a uniform-range assumption or review the actual reads in the advisor.' : error}</p>{needsRiverRanges && choice ? <button className="secondary-button" onClick={() => setUniform(true)}>Use uniform ranges for missing reads</button> : !needsRiverRanges && <button className="text-button" onClick={retry}>Retry analysis</button>}{(!challenge || choice) && <button className="text-button" onClick={() => onAdvisor(table)}>Review betting context <ArrowUpRight size={15}/></button>}</div>}
      {!challenge && <ShareSpot table={table} />}
    </section>
    <aside ref={feedback} tabIndex={-1} aria-label="River’s feedback" className={`challenge-insight ${choice ? 'revealed' : ''}`} aria-live="polite">
      {comparison && <section className="beat-my-spot-result" aria-label="Head-to-head comparison">
          <p className="eyebrow">HEAD TO HEAD</p>
          <h3>{comparison.verdict ? `You ${comparison.verdict} their play` : comparison.actual ? 'Your plays, side by side' : 'A spot to compare with River'}</h3>
          <dl>
            <div><dt>Your play</dt><dd>{selected?.label}{raiseTo !== undefined && ` · ${money(table, raiseTo)} total`}</dd></div>
            <div><dt>Sender’s play</dt><dd>{comparison.actual ? <>
              <span className="beat-my-spot-action">{comparison.actual.action === 'raise' && table.toCall === 0 ? 'bet' : comparison.actual.action}</span>
              {comparison.actual.amount !== undefined && ` · ${money(table, comparison.actual.amount)}${comparison.actual.action === 'raise' && table.toCall > 0 ? ' total' : ''}`}
            </> : 'Not recorded'}</dd></div>
            <div><dt>Your EV vs River</dt><dd>{!reveal?.data ? 'Unavailable' : comparison.riverDelta === null ? 'Not modeled' : ev(comparison.riverDelta)}</dd></div>
          </dl>
          {comparison.actual && !comparison.verdict && <p>There isn’t enough information to compare these plays by EV.</p>}
          <div className="beat-my-spot-actions">
            <a className="secondary-button" href={`#${explorerId}`} onClick={event => {
              event.preventDefault();
              const target = document.getElementById(explorerId);
              target?.focus({ preventScroll: true });
              target?.scrollIntoView({ block: 'start' });
            }}>Explore What if? <ArrowRight size={15}/></a>
            <button className="text-button" onClick={onTrain}><Target size={15}/> Daily Trainer</button>
          </div>
      </section>}
      {reveal?.data ? <>
        <p className="eyebrow">{choice === best && !separateRaise ? 'A GOOD READ.' : 'A CHANCE TO SHARPEN YOUR READ.'}</p>
        <h2>River would <em>{reveal.data.analysis.action.toLowerCase()}.</em></h2>
        {reveal.data.analysis.amount > 0 && <p className="reveal-size">{money(table, reveal.data.analysis.amount)} {best === 'Raise' ? 'additional chips' : 'to continue'}</p>}
        <p className="reveal-reason">{reveal.data.analysis.reason}</p>
        <div className="ev-heading"><strong>Compare the plays</strong><span>Estimated EV</span></div>
        <div className="ev-comparison">{reveal.data.choices.map(c => <div key={c.choice} className={best === c.choice ? 'river-choice' : ''}><span>{c.label}{choice === c.choice && !separateRaise && <small>YOUR PICK</small>}{best === c.choice && <small>RIVER’S PICK</small>}</span><strong>{!c.available ? 'Not available' : c.ev === null ? 'Not modeled' : ev(c.ev)}</strong></div>)}
          {separateRaise && compareChoices(table, reveal.data.analysis, raiseTo).filter(c => c.choice === 'Raise').map(c => <div key="locked-raise"><span>{c.label} to {money(table, raiseTo!)} <small>YOUR PICK</small></span><strong>{c.ev === null ? 'Not modeled' : ev(c.ev)}</strong></div>)}
        </div>
        <p className="help-text">Your pick: {selected?.label}. Equity {(reveal.data.analysis.equity * 100).toFixed(1)}% · Call needs {(reveal.data.analysis.required * 100).toFixed(1)}%.</p>
        <p className="ev-caveat">EV is a showdown-only estimate from this decision; past chips are sunk. Raise EV assumes every active opponent calls at the same equity, with no fold equity or future bets. Missing bettor commitments and unequal all-ins are not modeled. River’s heuristic pick need not maximize these simplified numbers.</p>
        {next && <button className="primary-button next-spot" onClick={next}>Next hand <ArrowRight size={17} /></button>}
      </> : !comparison && <>
        <div className="insight-mark"><Target size={29} strokeWidth={1.3} /></div><p className="eyebrow">A LITTLE PRACTICE. A BETTER INSTINCT.</p><h2>Good decisions<br/>start with <em>you.</em></h2><p>Read the board. Consider the price. Make your play before seeing River’s take.</p><div className="insight-rule"/><p className="muted">No timer. No pressure.<br/>Just one thoughtful hand at a time.</p>
      </>}
      <p className="spot-assumptions">{spotAssumptions(table)}</p>
      {(!challenge || choice) && <button className="text-button advisor-link" onClick={() => onAdvisor(table)}>Open spot in full table advisor <ArrowUpRight size={16}/></button>}
    </aside>
    {explore && reveal && <div id={explorerId} tabIndex={-1} className="spot-explorer"><WhatIfExplorer table={table} /></div>}
  </div>;
}

export function SharedChallenge({ spot, onAdvisor, onTrain }: { spot: SharedSpot; onAdvisor: (table: TableState) => void; onTrain: () => void }) {
  const [choice, setChoice] = useState<Choice>();
  if (!spot.table) return <section className="spot-invalid"><p className="eyebrow">LET’S GET THE WHOLE PICTURE.</p><h1>This spot link needs a fix.</h1><p role="alert">{spot.error}</p><button className="primary-button" onClick={onTrain}>Try the daily trainer <ArrowRight size={16}/></button></section>;
  return <><div className="page-title"><div><p className="eyebrow">ONE HAND. YOUR CALL.</p><h1>{spot.challenge ? 'Beat My Spot' : <>What would you do<span>?</span></>}</h1><p className="page-subtitle">{spot.challenge ? 'Make your play, then see how it compares with your friend’s and River’s.' : 'A friend dealt you a decision. Play it your way.'}</p></div>{!spot.challenge && <button className="secondary-button" onClick={onTrain}><Target size={16}/>Daily trainer</button>}</div><Challenge key={spotURL(spot.table, 'https://river.invalid')} table={spot.table} choice={choice} onChoose={c => setChoice(c)} onAdvisor={onAdvisor} subtitle={spot.challenge ? 'BEAT MY SPOT' : 'SHARED SPOT'} challenge={spot.challenge} onTrain={onTrain} explore /></>;
}

export function DailyTrainer({
  onAdvisor,
  studyDays = new Set<string>(),
  initialMode = 'daily',
  sprintTarget,
  onModeChange,
  onRecordSprintAnswer,
  onSprintComplete,
}: {
  onAdvisor: (table: TableState) => void;
  studyDays?: Set<string>;
  initialMode?: 'daily' | 'sprint';
  sprintTarget?: LeakTarget;
  onModeChange?: (mode: 'daily' | 'sprint') => void;
  onRecordSprintAnswer?: (spotId: string, action: Choice, evaluation: LeakDrillEvaluation) => void;
  onSprintComplete?: (summary: SprintSummary) => void;
}) {
  const [mode, setModeState] = useState<'daily' | 'sprint'>(initialMode);
  useEffect(() => { setModeState(initialMode); }, [initialMode]);
  const setMode = (next: 'daily' | 'sprint') => { setModeState(next); onModeChange?.(next); };
  const [day, setDay] = useState(localDay), [history, setHistory] = useState<TrainerHistory>(readTrainer);
  const [index, setIndex] = useState(() => Math.min(4, readTrainer()[localDay()]?.choices.length || 0));
  const [finished, setFinished] = useState(() => readTrainer()[localDay()]?.choices.length === 5);
  const [storageError, setStorageError] = useState(false);
  const [spots, setSpots] = useState(() => dailySpots(day));
  const lock = useRef(false);
  const handStart = useRef<HTMLDivElement>(null);
  const completion = useRef<HTMLElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    const target = finished ? completion.current : handStart.current;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
    moveFocus.current = false;
  }, [index, finished]);
  const advance = () => {
    moveFocus.current = true;
    if (index === 4) setFinished(true);
    else setIndex(i => i + 1);
  };
  useEffect(() => {
    const refresh = () => {
      const next = localDay();
      if (next !== day) { setDay(next); setSpots(dailySpots(next)); setIndex(0); setFinished(false); }
    };
    const sync = (e: StorageEvent) => { if (e.key === TRAINER_KEY || e.key === null) { const h = readTrainer(); setHistory(h); const n = h[localDay()]?.choices.length || 0; setIndex(Math.min(4, n)); setFinished(n === 5); } };
    const timer = setInterval(refresh, 30000);
    window.addEventListener('focus', refresh); window.addEventListener('storage', sync);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('storage', sync); };
  }, [day]);
  useEffect(() => { lock.current = false; }, [index, day]);
  const run = history[day] || { choices: [], correct: [] }, stats = trainerStats(history, day);
  const streak = combinedStudyStreak(history, studyDays, day);
  const choose = (choice: Choice, correct: boolean) => {
    if (lock.current || run.choices[index] || localDay() !== day) return;
    lock.current = true;
    const latest = readTrainer(), current = latest[day] || run;
    if (current.choices[index]) { setHistory(latest); return; }
    const next = { ...latest, ...history, [day]: { choices: [...current.choices, choice], correct: [...current.correct, correct] } };
    setHistory(next); if (!writeTrainer(next)) setStorageError(true);
  };
  return <>
    <div className="page-title"><div><p className="eyebrow">FIVE HANDS. A SHARPER EDGE.</p><h1>Your daily spot<span>.</span></h1><p className="page-subtitle">A small ritual for better decisions at the table.</p></div><span className="trainer-date">{new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })} · New hands daily</span></div>
    <div className="trainer-mode-tabs" role="group" aria-label="Trainer mode">
      <button type="button" aria-pressed={mode === 'daily'} onClick={() => setMode('daily')} data-testid="trainer-tab-daily"><Target size={15}/> Daily 5</button>
      <button type="button" aria-pressed={mode === 'sprint'} onClick={() => setMode('sprint')} data-testid="trainer-tab-sprint"><Zap size={15}/> 60s Quick Drill</button>
    </div>
    <div className="trainer-stats"><div><Flame size={21}/><strong data-testid="trainer-streak-value">{streak}</strong><span>day streak</span></div><div><Target size={21}/><strong>{stats.accuracy === null ? '—' : `${stats.accuracy}%`}</strong><span>all-time accuracy · {stats.attempts} decisions</span></div><div><Check size={21}/><strong>{run.choices.length}/5</strong><span>hands today</span></div></div>
    {storageError && <p className="storage-warning" role="alert">Browser storage is unavailable. Your drill works, but this progress will not survive closing the page.</p>}
    {mode === 'sprint' ? (
      <QuickDrillSprint
        key={sprintTarget ? `${sprintTarget.street}:${sprintTarget.title}` : "normal"}
        target={sprintTarget}
        onRecordAnswer={(spotId, action, evaluation) => onRecordSprintAnswer?.(spotId, action, evaluation)}
        onSprintComplete={(summary) => onSprintComplete?.(summary)}
        onBackToDaily={() => setMode('daily')}
      />
    ) : finished ? <>
      <section ref={completion} tabIndex={-1} aria-label="Daily drill complete" className="trainer-complete"><div className="completion-icon"><Trophy size={38} strokeWidth={1.2}/></div><p className="eyebrow">YOUR FIVE MINUTES, WELL PLAYED.</p><h2>Better by a little.<br/><em>Every single day.</em></h2><p>You matched River on <strong>{run.correct.filter(Boolean).length} of 5</strong> hands today.</p><p className="muted">Your next drill arrives tomorrow. Keep the conversation going with a friend.</p><ShareSpot table={spots[4]}/><button className="text-button" onClick={() => { moveFocus.current = true; setIndex(0); setFinished(false); }}>Review today’s hands <ArrowRight size={16}/></button></section>
      <AdBanner placement="daily5" />
    </> : <>
      <div ref={handStart} tabIndex={-1} aria-label={`Hand ${index + 1} of 5`} className="drill-progress"><span>HAND {index + 1} OF 5</span><div>{spots.map((_, i) => <span key={i} className={i < run.choices.length ? 'done' : i === index ? 'current' : ''}/>)}</div><span>{run.correct.filter(Boolean).length} matched</span></div>
      <Challenge key={`${day}-${index}`} table={spots[index]} choice={run.choices[index]} onChoose={choose} onAdvisor={onAdvisor} subtitle={`DAILY DRILL · HAND ${index + 1}`} next={run.choices[index] ? advance : undefined}/>
    </>}
  </>;
}
