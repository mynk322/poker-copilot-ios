import { normalizedTable } from './betting';
import { analyze } from './engine';
import type { Analysis } from './engine';
import {
  challengeURL, compareChoices, compareHeadToHead, publicSpotBase, readSpot, recommendedChoice,
  revealSpot, savedChallengeURL, seeded, spotSeed, spotURL,
} from './spots';
import type { ActualPlay, Choice, ChoiceEV, SharedSpot } from './spots';
import { BOARD_COUNT } from './types';
import type { SavedHand, TableState } from './types';

export type PackSpot = { table: TableState; actual?: ActualPlay };
export type PackSpots = [PackSpot, PackSpot, PackSpot];
export type SharedPack = { spots: PackSpots; error?: never } | { error: string; spots?: never };
export type PackAnalysis = { analysis: Analysis; choices: ChoiceEV[] };
const MAX_PACK_URL_LENGTH = 12000;

function decisionTable(table: TableState): TableState {
  const count = BOARD_COUNT[table.street];
  return { ...table, board: [...table.board.slice(0, count), ...Array(5 - count).fill(null)] };
}

function packLink(spots: string[], base = publicSpotBase) {
  if (spots.length !== 3) throw new Error('A challenge pack needs exactly three spots.');
  const url = new URL(base);
  url.search = 'pack=1';
  url.hash = '';
  for (const spot of spots) url.searchParams.append('s', new URL(spot).search.slice(1));
  if (url.href.length > MAX_PACK_URL_LENGTH)
    throw new Error('This 3-hand pack is too long for a single link. Trim custom opponent ranges or pick different hands.');
  return url.href;
}

export function packURL(entries: PackSpot[], base = publicSpotBase) {
  return packLink(entries.map(({ table, actual }) => actual
    ? challengeURL(decisionTable(table), actual)
    : spotURL(decisionTable(table))), base);
}

function savedSpotURL(hand: SavedHand) {
  return savedChallengeURL(hand, decisionTable(hand.table), hand.table.bettingConfirmed === false);
}

export function savedPackURL(hands: SavedHand[]) {
  return packLink(hands.map(savedSpotURL));
}

export function readPack(search: string): SharedPack | null {
  const params = new URLSearchParams(search);
  if (params.get('pack') !== '1') return null;
  const [first, second, third, ...extra] = params.getAll('s');
  if (!first || !second || !third || extra.length) return { error: 'A challenge pack needs exactly three spots.' };
  const [a, b, c] = [first, second, third].map(readSpot);
  if (!a?.table) return { error: `Spot 1: ${a?.error || 'This spot is missing or invalid.'}` };
  if (!b?.table) return { error: `Spot 2: ${b?.error || 'This spot is missing or invalid.'}` };
  if (!c?.table) return { error: `Spot 3: ${c?.error || 'This spot is missing or invalid.'}` };
  return { spots: [toPackSpot(a), toPackSpot(b), toPackSpot(c)] };
}

function toPackSpot({ table, challenge }: Extract<SharedSpot, { table: TableState }>): PackSpot {
  return { table, actual: challenge?.actual };
}

function savedSpot(hand: SavedHand) {
  try {
    const spot = readSpot(new URL(savedSpotURL(hand)).search);
    if (spot?.table) return spot;
  } catch { return null; }
  return null;
}

export function shareablePackHands(hands: SavedHand[]) {
  return hands.filter(savedSpot);
}

export function topToughestSpots(hands: SavedHand[], count = 3) {
  return hands.flatMap(hand => {
    const spot = savedSpot(hand);
    if (!spot) return [];
    const { table } = spot;
    let loss = 0, gap = Infinity;
    try {
      const analysis = analyze(table, 900, seeded(spotSeed(table)));
      const choices = compareChoices(table, analysis);
      const modeled = choices.filter(pick => pick.available && pick.ev !== null).sort((a, b) => b.ev! - a.ev!);
      if (modeled.length >= 2) gap = (modeled[0].ev! - modeled[1].ev!) / table.bigBlind;
      if (modeled[0] && spot.challenge?.actual) {
        const reveal = revealSpot(modeled[0].choice, { analysis, choices }, spot.challenge)!;
        loss = Math.max(0, compareHeadToHead(table, reveal).senderDelta ?? 0) / table.bigBlind;
      }
    } catch {
      // Shareable spots can still require additional reads before River can model them.
    }
    return [{ hand, loss, gap }];
  }).sort((a, b) => b.loss - a.loss || a.gap - b.gap ||
    Date.parse(b.hand.date) - Date.parse(a.hand.date) || a.hand.id.localeCompare(b.hand.id))
    .slice(0, count).map(({ hand }) => hand);
}

export function scorePackSpot({ table, actual }: PackSpot, choice: Choice | undefined, data: PackAnalysis | null) {
  if (!choice) return null;
  const input = normalizedTable(table);
  const pick = compareChoices(input).find(pick => pick.available && pick.choice === choice);
  if (!pick) return null;
  const raiseTo = choice === 'Raise' ? pick.amount + (input.committed || 0) : undefined;
  const reveal = revealSpot(choice, data, { actual }, raiseTo)!;
  const comparison = compareHeadToHead(input, reveal);
  const riverChoice = data ? recommendedChoice(input, data.analysis) : null;
  return { ...reveal, ...comparison, riverChoice, matchesRiver: riverChoice !== null && choice === riverChoice };
}

export function scorePackMatch(spots: PackSpots, choices: readonly (Choice | undefined)[], analyses: readonly (PackAnalysis | null)[]) {
  const reveals = spots.map((spot, i) => scorePackSpot(spot, choices[i], analyses[i] ?? null));
  const total = (key: 'riverDelta' | 'senderDelta') => {
    let bigBlinds = 0, count = 0;
    reveals.forEach((reveal, i) => {
      const delta = reveal?.[key];
      if (delta != null) { bigBlinds += delta / spots[i].table.bigBlind; count++; }
    });
    return count ? { bigBlinds, count } : null;
  };
  return {
    reveals,
    scorecard: reveals.every(reveal => reveal !== null) ? {
      score: reveals.filter(reveal => reveal?.matchesRiver).length,
      analyzed: reveals.filter(reveal => reveal?.riverChoice).length,
      river: total('riverDelta'),
      sender: total('senderDelta'),
    } : null,
  };
}
