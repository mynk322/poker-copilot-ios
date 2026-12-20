import { useEffect, useId, useMemo, useState } from 'react';
import { ArrowRight, FlaskConical, LoaderCircle, RotateCcw } from 'lucide-react';
import type { Analysis } from './engine';
import { bettingLimits, normalizedTable } from './betting';
import { money } from './types';
import type { TableState } from './types';
import { buildWhatIf, EXPLORER_PROFILES, initialWhatIf, PROFILE_RANGES, whatIfComparison } from './what-if';
import type { ExplorerProfile } from './what-if';
import './what-if.css';

function useAnalysis(table: TableState | null) {
  const [response, setResponse] = useState<{ table: TableState; retry: number; analysis?: Analysis; error?: string }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!table) return;
    let worker: Worker | undefined, canceled = false;
    const fail = () => { if (!canceled) setResponse({ table, retry, error: 'Analysis could not load. Retry when connected.' }); };
    const timer = setTimeout(() => {
      try {
        worker = new Worker(new URL('./what-if.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }) => { if (!canceled) setResponse({ table, retry, ...data }); };
        worker.onerror = fail;
        worker.postMessage({ table });
      } catch { fail(); }
    }, 180);
    return () => { canceled = true; clearTimeout(timer); worker?.terminate(); };
  }, [table, retry]);
  const current = response?.table === table && response.retry === retry ? response : undefined;
  return { analysis: current?.analysis, error: current?.error, retry: () => setRetry(n => n + 1) };
}

export function WhatIfExplorer({ table: original, context = 'original spot' }: { table: TableState; context?: string }) {
  const id = useId();
  const [draft, setDraft] = useState(() => initialWhatIf(original));
  const baseline = useMemo(() => normalizedTable(original), [original]);
  const scenario = useMemo(() => {
    try { return { ...buildWhatIf(original, draft), error: '' }; }
    catch (error) { return { table: null, raiseTo: undefined, error: error instanceof Error ? error.message : 'Check your sizing.' }; }
  }, [original, draft]);
  const unchanged = draft.pot === String(baseline.pot) && draft.call === String(baseline.toCall) && !Object.values(draft.profiles).some(Boolean);
  const before = useAnalysis(baseline);
  const after = useAnalysis(unchanged ? null : scenario.table);
  const analysis = unchanged ? before.analysis : after.analysis;
  const analysisError = unchanged ? before.error : after.error;
  const ready = !scenario.error && scenario.table && analysis;
  const comparison = ready && before.analysis ? whatIfComparison(baseline, before.analysis, scenario.table!, analysis!, scenario.raiseTo) : null;
  const limits = scenario.table ? bettingLimits(scenario.table) : bettingLimits(baseline);
  const signed = (n: number) => `${n >= 0 ? '+' : '−'}${money(baseline, Math.abs(n))}`;
  const ev = (value: { available: boolean; ev: number | null }) => !value.available ? 'Unavailable' : value.ev === null ? 'Not modeled' : signed(value.ev);
  const profileChanged = Object.values(draft.profiles).some(Boolean);
  const dirty = !unchanged || !!draft.raiseTo;
  const resultCard = (label: string, result?: Analysis, hypothetical = false) => <section className={`what-if-result ${hypothetical ? 'hypothetical' : ''}`} aria-label={`${label} result`}>
    <p className="eyebrow">{label}</p>
    {result ? <>
      <h3>{result.action}{result.amount > 0 && <small>{money(baseline, result.amount)} extra</small>}</h3>
      <div className="what-if-equity"><span>Equity</span><strong>{(result.equity * 100).toFixed(1)}%</strong></div>
      {hypothetical && before.analysis && <p className="what-if-equity-delta">{((result.equity - before.analysis.equity) * 100) >= 0 ? '+' : '−'}{Math.abs((result.equity - before.analysis.equity) * 100).toFixed(1)} pp vs original</p>}
      <p className="what-if-result-context">Pot {money(baseline, hypothetical ? scenario.table!.pot : baseline.pot)} · Call {money(baseline, hypothetical ? scenario.table!.toCall : baseline.toCall)}</p>
    </> : <p className="what-if-pending">{hypothetical && scenario.error ? 'Check sizing below.' : (hypothetical ? analysisError : before.error) ? 'Analysis unavailable.' : <><LoaderCircle size={14} className="spin" /> Estimating…</>}</p>}
  </section>;
  return <section className="what-if-explorer" aria-labelledby={`${id}-title`}>
    <header className="what-if-header"><div><p className="eyebrow"><FlaskConical size={14} /> A DIFFERENT READ. A DIFFERENT PLAY.</p><h2 id={`${id}-title`}>What if<span>?</span></h2><p>Change the read. Find the turning point.</p></div><button className="secondary-button" disabled={!dirty} onClick={() => setDraft(initialWhatIf(original))}><RotateCcw size={14} /> Reset</button></header>
    <p className="what-if-private">A private sandbox. Your {context}, notes, and table stay unchanged.</p>
    <div className="what-if-layout">
      <div className="what-if-controls">
        <fieldset><legend>Opponent profiles</legend><p className="what-if-help" id={`${id}-profiles`}>Keep each original read, or replace it with a hypothetical profile and range.</p>
          {baseline.players.map((p, i) => p.active && <label className="what-if-profile" key={p.id}><span>Opponent {i + 1}<small>Original: {p.style}{p.range?.trim() ? ' · explicit range' : ''}</small></span><select aria-describedby={`${id}-profiles`} value={draft.profiles[p.id] || ''} onChange={e => setDraft(d => ({ ...d, profiles: { ...d.profiles, [p.id]: e.target.value as ExplorerProfile | '' } }))}><option value="">Original read</option>{EXPLORER_PROFILES.map(profile => <option key={profile}>{profile}</option>)}</select></label>)}
        </fieldset>
        {profileChanged && <p className="what-if-help">Changed profiles use illustrative fixed ranges, replacing original reads in this sandbox only. They are not inferred from the betting history. Unknown assumes every legal hand.</p>}
        {profileChanged && <details className="what-if-ranges"><summary>View assumed ranges</summary>{baseline.players.map((p, i) => { const profile = draft.profiles[p.id]; return p.active && profile ? <p key={p.id}><strong>Opponent {i + 1} · {profile}</strong><code>{PROFILE_RANGES[profile]}</code></p> : null; })}</details>}
        <fieldset className="what-if-sizes"><legend>Try a different price <span>({baseline.currency})</span></legend>
          <label>Pot<input type="number" inputMode="decimal" min="0" max="1000000000" step="any" value={draft.pot} onChange={e => setDraft(d => ({ ...d, pot: e.target.value }))} aria-describedby={`${id}-sizing ${id}-error`} /><small>Includes the bet faced</small></label>
          <label>To call<input type="number" inputMode="decimal" min="0" max="1000000000" step="any" value={draft.call} onChange={e => setDraft(d => ({ ...d, call: e.target.value }))} aria-describedby={`${id}-sizing ${id}-error`} /><small>Additional chips owed</small></label>
          <label className="what-if-bet">Bet / raise to<input type="number" inputMode="decimal" min={limits.minimum} max={limits.maximum} step="any" placeholder="River’s size" value={draft.raiseTo} onChange={e => setDraft(d => ({ ...d, raiseTo: e.target.value }))} aria-describedby={`${id}-sizing ${id}-error`} /><small>{limits.canRaise ? `${money(baseline, limits.minimum)}–${money(baseline, limits.maximum)} total this street` : 'No further raise available'}</small></label>
        </fieldset>
        <p className="what-if-help" id={`${id}-sizing`}>A custom bet changes the bet/raise EV row, not River’s suggested size. Changing the call resizes known current wagers while keeping opponent bankrolls fixed.</p>
      </div>
      <div className="what-if-output" aria-live="polite" aria-busy={!scenario.error && !analysisError && !analysis}>
        <div className="what-if-results">{resultCard('Original', before.analysis)}<ArrowRight className="what-if-between" size={17} />{resultCard('What if', ready ? analysis : undefined, true)}</div>
        <p id={`${id}-error`} className="what-if-error" role={scenario.error || analysisError ? 'alert' : undefined}>{scenario.error || analysisError || ''}</p>
        {before.error && <p className="what-if-error" role="alert">Original: {before.error}</p>}
        {(before.error || analysisError) && <button className="text-button" onClick={() => { before.retry(); after.retry(); }}>Retry analysis</button>}
        {comparison && <table className="what-if-ev"><caption>Showdown EV comparison <span>Delta is What if minus Original.</span></caption><thead><tr><th scope="col">Play</th><th scope="col">Original</th><th scope="col">What if</th><th scope="col">Δ EV</th></tr></thead><tbody>{comparison.map(c => <tr key={c.choice}><th scope="row">{c.choice === 'Call' ? 'Call / Check' : c.choice === 'Raise' ? 'Bet / Raise' : c.label}</th><td>{ev(c.original)}{c.original.available && c.original.amount > 0 && <small>{money(baseline, c.original.amount)} extra</small>}</td><td>{ev(c)}{c.available && c.amount > 0 && <small>{money(baseline, c.amount)} extra</small>}</td><td className={c.delta !== null && c.delta > 0 ? 'positive' : ''}>{c.delta === null ? '—' : signed(c.delta)}</td></tr>)}</tbody></table>}
        {ready && <p className="what-if-reason">{analysis!.reason}</p>}
      </div>
    </div>
    <footer className="what-if-caveat">Study estimates, not a solver. Equity is range-dependent (4,500 seeded deals; exact heads-up river). EV assumes showdown, no rake or future bets; raises assume every opponent calls with unchanged equity and no fold equity. Missing commitments and unequal all-ins are not modeled. River’s heuristic recommendation need not maximize this simplified EV.</footer>
  </section>;
}
