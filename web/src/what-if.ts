import { bettingLimits, inferredCommitment, normalizedTable } from './betting';
import type { Analysis } from './engine';
import { compareChoices, seedOf } from './spots';
import { BOARD_COUNT } from './types';
import type { TableState } from './types';

export const EXPLORER_PROFILES = ['Tight', 'Loose', 'Aggressive', 'Passive', 'Unknown'] as const;
export type ExplorerProfile = typeof EXPLORER_PROFILES[number];
export interface WhatIfDraft {
  profiles: Record<string, ExplorerProfile | ''>;
  pot: string;
  call: string;
  raiseTo: string;
}

// Explicit, illustrative range assumptions, not inferred betting reads. Using
// fixed presets also makes a changed read meaningful on a context-free link.
export const PROFILE_RANGES: Record<ExplorerProfile, string> = {
  Tight: 'AA,KK,QQ,JJ,TT,99,88,AK,AQ,KQ',
  Loose: '22+,A2s+,K2s+,Q8s+,J8s+,T8s+,98s,87s,76s,A2o+,K8o+,Q9o+,J9o+',
  Aggressive: '88+,ATs+,KTs+,QTs+,JTs,T9s,98s,87s,76s,A5s,A4s,A3s,A2s,AJo+,KQo',
  Passive: 'TT+,AQs+,KQs,AQo+,KQo',
  Unknown: '*',
};

export function initialWhatIf(table: TableState): WhatIfDraft {
  const t = normalizedTable(table);
  return { profiles: {}, pot: String(t.pot), call: String(t.toCall), raiseTo: '' };
}

function amount(value: string, label: string) {
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n) || n < 0 || n > 1e9)
    throw new Error(`${label} must be a number from 0 to 1,000,000,000.`);
  return n;
}

export function buildWhatIf(original: TableState, draft: WhatIfDraft) {
  const base = normalizedTable(original);
  const pot = amount(draft.pot, 'Pot'), toCall = amount(draft.call, 'To call');
  if (pot < toCall) throw new Error('Pot includes the bet faced and must be at least the amount to call.');
  const committed = base.committed || 0, current = committed + toCall;
  const changedCall = toCall !== base.toCall;
  const players = base.players.map(p => {
    let next = { ...p };
    const allInCaller = p.stack === 0 && (base.street === 0 ? p.preflop === 'called' : p.action === 'called');
    if (changedCall && p.active && p.committed !== undefined && !allInCaller) {
      const old = p.committed;
      // Move known current wagers to the new price, keeping each bankroll fixed.
      // Earlier/lower contributions only shrink if they exceed that new price.
      const wager = old >= committed + base.toCall && old > 0 ? current : Math.min(old, current);
      if (wager > old + p.stack) throw new Error('That call exceeds an opponent’s total chips. Lower the call.');
      next = { ...next, committed: wager, stack: p.stack + old - wager };
    }
    const profile = draft.profiles[p.id];
    if (p.active && profile) next = { ...next, style: profile, range: PROFILE_RANGES[profile] };
    return next;
  });
  const table: TableState = { ...base, hero: [...base.hero], board: [...base.board], players, pot, toCall,
    // Let bettingLimits derive the last full increment from the existing levels
    // (including posted blinds); the entire call is not a raise increment.
    minRaise: changedCall ? base.bigBlind : base.minRaise };
  if (changedCall) {
    // A short all-in call is not an intermediate full bet. The engine cannot
    // identify that from an unrecorded multiway bettor, so exclude only those
    // callers when deriving this draft's full-raise increment.
    table.minRaise = bettingLimits({ ...table, players: players.map(p =>
      p.active && p.stack === 0 && (base.street === 0 ? p.preflop === 'called' : p.action === 'called') && (p.committed || 0) < current
        ? { ...p, active: false } : p) }).minimum;
  }
  const normalized = normalizedTable(table);
  if (normalized.toCall > toCall + 1e-6) throw new Error('To call is below the required preflop blind.');
  // Without a recorded raise, two opponents and no hero investment identify
  // the lone bettor/caller even when the bettor's opening action is unlabeled.
  const onlyBettorAndCaller = committed === 0 && players.length === 2 &&
    players.every(p => p.active) && players.some(p => p.action === 'called') &&
    players.every(p => p.action === 'called' || (p.committed || 0) === current);
  // An explicit raise always makes earlier calls ambiguous: missing hero
  // investment is not proof that hero never participated in an earlier wager.
  const singlePostflopPrice = table.street > 0 && !players.some(p => p.action === 'raised') &&
    (onlyBettorAndCaller || !players.some(p =>
      (p.committed || 0) > 0 && !['bet', 'called'].includes(p.action || '')));
  const contributions = table.players.map((p, i) => ({ p, amount: p.committed || (p.active && p.stack > 0 && (
    (table.street === 0 && ['unknown', 'limped'].includes(p.preflop || 'unknown')) ||
    (singlePostflopPrice && ['bet', 'called'].includes(p.action || ''))
  ) ? inferredCommitment(table, p, i + 1, current) : 0) }));
  const possibleBettors = contributions.filter(({ p }) => p.active && (table.street === 0
    ? !['called', 'limped'].includes(p.preflop || '') : !['called', 'checked'].includes(p.action || '')));
  const largestBettor = Math.max(0, ...possibleBettors.map(c => c.amount));
  // An outstanding price implies at least one current wager, even on a bare
  // shared link. Count it once, without inventing which unknown seat made it.
  // A short big blind does not post imaginary chips just because the full
  // blind remains the preflop call price. Voluntary bets still need a wager.
  const missingWager = toCall > 0 && (table.street > 0 || current > table.bigBlind)
    ? Math.max(0, current - largestBettor) : 0;
  const minimumPot = Math.max(normalized.pot, committed + contributions.reduce((sum, c) => sum + c.amount, 0) + missingWager);
  if (minimumPot > pot + 1e-6) throw new Error(`Pot must cover the known or implied street contributions (${minimumPot}).`);
  const limits = bettingLimits(table);
  const raiseTo = draft.raiseTo.trim() ? amount(draft.raiseTo, 'Bet / raise to') : undefined;
  if (raiseTo !== undefined && (!limits.canRaise || raiseTo < limits.minimum - 1e-6 || raiseTo > limits.maximum + 1e-6))
    throw new Error(limits.canRaise ? `Bet / raise to must be between ${limits.minimum} and ${limits.maximum}, including chips already committed.` : 'No further bet or raise is available with these stacks. Clear the bet / raise size.');
  return { table, raiseTo };
}

// Keep sampling stable when only sizing changes. Identical reads must not show
// an equity delta that is merely a fresh Monte Carlo draw.
export function whatIfSeed(table: TableState) {
  return seedOf(JSON.stringify([table.hero, table.board.slice(0, BOARD_COUNT[table.street]), table.street]));
}

export function whatIfComparison(original: TableState, baseline: Analysis, table: TableState, analysis: Analysis, raiseTo?: number) {
  const before = compareChoices(original, baseline), after = compareChoices(table, analysis, raiseTo);
  return after.map(choice => {
    const base = before.find(c => c.choice === choice.choice)!;
    return { ...choice, original: base, delta: choice.available && base.available && choice.ev !== null && base.ev !== null ? choice.ev - base.ev : null };
  });
}
