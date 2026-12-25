import { parseRange } from "./ranges";
import { RANKS } from "./types";
import type { Card, Tendency } from "./types";

export const POSITIONS = ["UTG", "HJ", "CO", "BTN", "SB", "BB"] as const;
export type Position = (typeof POSITIONS)[number];
export type TableSize = 2 | 6 | 9;
export type Scenario = "open" | "facing";
export type RangeAction = "Raise" | "Call" | "Fold";
export type ExploitTendency = "Balanced" | Tendency;
export const EXPLOIT_TENDENCIES: readonly {
  id: ExploitTendency; label: string; shortLabel: string; summary: string;
}[] = [
  { id: "Balanced", label: "Balanced", shortLabel: "Balanced", summary: "Use the default study range." },
  { id: "Nit", label: "Tight-Passive / Nit", shortLabel: "Nit", summary: "Folds too often but opens a strong range." },
  { id: "TAG", label: "TAG", shortLabel: "TAG", summary: "Plays a selective range aggressively." },
  { id: "LAG", label: "Loose-Aggressive / LAG", shortLabel: "LAG", summary: "Opens wide and re-raises often." },
  { id: "Calling Station", label: "Calling Station", shortLabel: "Station", summary: "Calls too often and rarely folds to pressure." },
  { id: "Maniac", label: "Maniac", shortLabel: "Maniac", summary: "Raises and re-raises very wide." },
];
export interface RangeSpot {
  size: TableSize;
  position: Position;
  scenario: Scenario;
  opener: Position;
}
export const POSITION_INFO: Record<Position, { name: string; tip: string }> = {
  UTG: { name: "Under the gun", tip: "First to act, with the whole table behind you. Start tight: strong pairs and high cards stand up better to a re-raise." },
  HJ: { name: "Hijack", tip: "Two seats before the button. There are still several players to get through; favor hands that can make strong top pairs." },
  CO: { name: "Cutoff", tip: "One seat before the button. Open more when the button is tight, but remember they can take position on you." },
  BTN: { name: "Button", tip: "Last to act after the flop. Position lets you play a wider range and make better decisions with more information." },
  SB: { name: "Small blind", tip: "You have chips invested, but act first after the flop. Against an open, this simplified plan prefers a 3-bet or a fold." },
  BB: { name: "Big blind", tip: "Your posted blind gives you a better price to call. Defend selectively: a discount does not make every hand profitable." },
};

export const HAND_CLASSES = RANKS.flatMap((rank, row) => RANKS.map((other, col) =>
  row === col ? rank + other : row < col ? rank + other + "s" : other + rank + "o",
));

/** Authored, pure-action study presets, not solver frequencies or engine ranges. */
const OPEN: Record<Position, string> = {
  UTG: "66+, ATs+, KJs+, QJs, JTs, T9s, AQo+",
  HJ: "55+, A7s+, A5s-A2s, KTs+, QTs+, JTs, T9s, 98s, AJo+, KQo",
  CO: "44+, A2s+, K8s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, ATo+, KJo+, QJo",
  BTN: "22+, A2s+, K2s+, Q5s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A2o+, K8o+, Q9o+, J9o+, T9o",
  SB: "22+, A2s+, K5s+, Q8s+, J8s+, T8s+, 97s+, 87s, 76s, 65s, A7o+, K9o+, QTo+, JTo",
  BB: "AA", // No first-in BB decision; blocked by availablePositions.
};
const HU_OPEN = "22+, A2s+, K2s+, Q2s+, J4s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, A2o+, K2o+, Q5o+, J7o+, T8o+, 98o, 87o";
const DEFENSE = {
  early: { raise: "QQ+, AKs, AKo", call: "66-JJ, AJs-AQs, KQs, QJs, JTs, AQo" },
  middle: { raise: "JJ+, AQs+, AKo, A5s", call: "55-TT, ATs-AJs, KJs+, QJs, JTs, T9s, AQo" },
  late: { raise: "TT+, AJs+, KQs, AQo+, A5s-A4s", call: "22-99, A2s-ATs, KTs-KJs, QTs+, JTs, T9s, 98s, 87s, AJo, KQo" },
  blind: { raise: "99+, ATs+, KJs+, AQo+, A5s-A2s", call: "22-88, A6s-A9s, K2s-KTs, Q5s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A2o-AJo, K8o+, Q9o+, J9o+, T9o" },
};
const BB_CALL = {
  early: "22-JJ, A2s-AQs, K9s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, 65s, AJo-AQo, KQo",
  middle: "22-TT, A2s-AJs, K7s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 76s, 65s, 54s, ATo-AQo, KJo+, QJo, JTo",
  late: "22-99, A2s-ATs, K2s+, Q5s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A2o-AJo, K8o+, Q9o+, J9o+, T9o, 98o",
};

function classesIn(notation: string): Set<string> {
  return new Set(parseRange(notation).map(({ a, b }) => {
    const high = 12 - Math.max(a >> 2, b >> 2), low = 12 - Math.min(a >> 2, b >> 2);
    return RANKS[high] + RANKS[low] + (high === low ? "" : a % 4 === b % 4 ? "s" : "o");
  }));
}
const cache = new Map<string, Set<string>>();
function inRange(hand: string, notation: string) {
  if (!cache.has(notation)) cache.set(notation, classesIn(notation));
  return cache.get(notation)!.has(hand);
}

export function availablePositions(size: TableSize, scenario: Scenario): Position[] {
  if (size === 2) return scenario === "open" ? ["SB"] : ["BB"];
  return POSITIONS.filter(p => scenario === "open" ? p !== "BB" : p !== "UTG");
}
export function availableOpeners(size: TableSize, position: Position): Position[] {
  if (size === 2) return ["SB"];
  return POSITIONS.slice(0, POSITIONS.indexOf(position));
}
export function normalizeSpot(spot: RangeSpot): RangeSpot {
  const positions = availablePositions(spot.size, spot.scenario);
  const position = positions.includes(spot.position) ? spot.position : positions[0];
  const openers = availableOpeners(spot.size, position);
  const opener = openers.includes(spot.opener) ? spot.opener : openers.at(-1) ?? "UTG";
  return { ...spot, position, opener };
}
function balancedAction(hand: string, spot: RangeSpot): RangeAction {
  if (spot.scenario === "open") {
    const notation = spot.size === 2 ? HU_OPEN : spot.size === 9 && spot.position === "UTG"
      ? "77+, AJs+, KQs, AQo+" : OPEN[spot.position];
    return inRange(hand, notation) ? "Raise" : "Fold";
  }
  const group = spot.opener === "UTG" ? "early" : spot.opener === "HJ" ? "middle" : spot.opener === "SB" ? "blind" : "late";
  const preset = DEFENSE[group];
  if (inRange(hand, preset.raise)) return "Raise";
  // A simple raise-or-fold cold defense avoids weak out-of-position flats.
  if (spot.position === "SB") return "Fold";
  const calls = spot.position === "BB" && group !== "blind" ? BB_CALL[group] : preset.call;
  return inRange(hand, calls) ? "Call" : "Fold";
}

const SHIFT_REASONS: Record<Tendency, Record<Scenario, string>> = {
  Nit: {
    open: "Steal a little wider from late position when the players behind you overfold.",
    facing: "Respect a tight opening range by dropping light 3-bets and dominated calls.",
  },
  TAG: {
    open: "Stay close to Balanced and give up the weakest late-position steal against disciplined aggression.",
    facing: "Stay close to Balanced and favor a flat over a marginal 3-bet where position allows.",
  },
  LAG: {
    open: "Trim weak offsuit opens that can't continue against frequent 3-bets.",
    facing: "3-bet wider for value and with selected blockers, and defend more hands in position.",
  },
  "Calling Station": {
    open: "Trade the weakest steals for hands that can make strong pairs against frequent calls.",
    facing: "3-bet more strong hands for value and drop light 3-bets that rely on folds.",
  },
  Maniac: {
    open: "Tighten first in and favor hands that can continue against frequent re-raises.",
    facing: "Punish very wide opens with more value 3-bets and calls, not fold-equity bluffs.",
  },
};

function exploitAction(hand: string, spot: RangeSpot, tendency: Tendency, base: RangeAction): RangeAction {
  const has = (notation: string) => inRange(hand, notation);
  if (spot.scenario === "open") {
    const { position } = spot;
    const late = position === "CO" || position === "BTN" || position === "SB";
    switch (tendency) {
      case "Nit":
        if (!late) return base;
        return has(spot.size === 2 ? "Q4o, J6o, T7o, 97o, 53s" : {
          CO: "33, K7s, Q8s, J8s, T7s, 65s, KTo",
          BTN: "Q4s, J6s, T6s, 64s, K7o, Q8o, J8o",
          SB: "K4s, Q7s, J7s, T7s, 54s, A6o, K8o, Q9o",
        }[position]) ? "Raise" : base;
      case "TAG":
        return late && has(spot.size === 2 ? "87o" : { CO: "76s", BTN: "J9o", SB: "K9o" }[position]) ? "Fold" : base;
      case "LAG":
        return has("A2o-A6o, K2o-K9o, Q5o-Q9o, J7o-J9o, T8o-T9o, 98o, 87o") ? "Fold" : base;
      case "Calling Station":
        if (has(spot.position === "UTG" ? "AJo, KQo" : "ATo+, KJo+, QJo")) return "Raise";
        return has("A2o-A6o, K2o-K8o, Q5o-Q9o, J7o-J9o, T8o-T9o, 98o, 87o, 54s, 64s, 65s") ? "Fold" : base;
      case "Maniac":
        return base === "Raise" && has(late ? "44+, A7s+, A5s, KTs+, QTs+, JTs, T9s, 98s, ATo+, KJo+, QJo" : "77+, ATs+, KJs+, QJs, JTs, AJo+, KQo") ? "Raise" : "Fold";
    }
  }
  const canCall = spot.position !== "SB";
  const inPosition = spot.size !== 2 && (canCall && spot.position !== "BB" || spot.opener === "SB");
  const early = spot.opener === "UTG" || spot.opener === "HJ";
  switch (tendency) {
    case "Nit":
      if (has("QQ+, AKs, AKo")) return "Raise";
      return canCall && base !== "Fold" && has("77-JJ, AQs, KQs") ? "Call" : "Fold";
    case "TAG":
      return base === "Raise" && has(spot.opener === "SB" ? "KJs" : "A5s") && inPosition ? "Call" : base;
    case "LAG":
      if (has(early ? "TT+, AQs+, AQo+, A5s-A4s" : "88+, ATs+, KJs+, AJo+, A5s-A3s")) return "Raise";
      if (base === "Fold" && inPosition && has(early ? "44+, A9s+, KTs+, QTs+, 98s, 87s" : "22+, A2s+, K9s+, Q9s+, J9s+, 76s+, ATo+, KJo+")) return "Call";
      return base;
    case "Calling Station":
    case "Maniac":
      if (has(tendency === "Calling Station"
        ? early ? "JJ+, AQs+, AQo+" : "99+, AJs+, KQs, AJo+, KQo"
        : early ? "TT+, AJs+, KQs, AQo+" : "88+, ATs+, KJs+, QJs, AJo+, KQo")) return "Raise";
      if (!canCall) return "Fold";
      if (tendency === "Maniac" && has(early ? "44+, A9s+, KTs+, QTs+, JTs, 98s, AJo+, KQo" : "22+, A7s+, K9s+, Q9s+, J9s+, 87s, A9o+, KTo+, QTo+, JTo")) return "Call";
      return base === "Raise" && has("A5s-A2s") ? "Fold" : base === "Raise" ? "Call" : base;
  }
}

export function recommendHand(hand: string, input: RangeSpot, tendency: ExploitTendency = "Balanced"): RangeAction {
  const spot = normalizeSpot(input);
  const base = balancedAction(hand, spot);
  return tendency === "Balanced" ? base : exploitAction(hand, spot, tendency, base);
}

export const comboCount = (hand: string) => hand.length === 2 ? 6 : hand.endsWith("s") ? 4 : 12;
export function compareTendencyShift(spot: RangeSpot, tendency: ExploitTendency) {
  const deltas: Record<RangeAction, number> = { Raise: 0, Call: 0, Fold: 0 };
  let shiftedHands = 0;
  let shiftedCombos = 0;
  for (const hand of HAND_CLASSES) {
    const base = recommendHand(hand, spot);
    const adjusted = recommendHand(hand, spot, tendency);
    if (base === adjusted) continue;
    const combos = comboCount(hand);
    shiftedHands++;
    shiftedCombos += combos;
    deltas[base] -= combos;
    deltas[adjusted] += combos;
  }
  return {
    shiftedHands, shiftedCombos,
    deltas: { Raise: deltas.Raise / 1326 * 100, Call: deltas.Call / 1326 * 100, Fold: deltas.Fold / 1326 * 100 },
    reason: tendency === "Balanced" ? "Using the Balanced study range." : SHIFT_REASONS[tendency][spot.scenario],
  };
}

export function comboToCards(hand: string): [Card, Card] {
  if (!HAND_CLASSES.includes(hand)) throw new RangeError(`Invalid starting hand: ${hand}`);
  return [hand[0] + "s", hand[1] + (hand.endsWith("s") ? "s" : "h")];
}
export function handCategory(hand: string): string {
  if (hand.length === 2) return "Pocket pair";
  const suited = hand.endsWith("s");
  if (hand[0] === "A") return suited ? "Suited ace" : "Offsuit ace";
  const gap = RANKS.indexOf(hand[1] as typeof RANKS[number]) - RANKS.indexOf(hand[0] as typeof RANKS[number]);
  if ("KQJT".includes(hand[0]) && "KQJT".includes(hand[1])) return suited ? "Suited broadway" : "Offsuit broadway";
  if (suited && gap === 1) return "Suited connector";
  if (suited && gap === 2) return "Suited one-gapper";
  return suited ? "Suited hand" : "Offsuit hand";
}
export function handExplanation(hand: string, spot: RangeSpot, tendency: ExploitTendency = "Balanced"): string {
  const action = recommendHand(hand, spot, tendency);
  if (tendency !== "Balanced") {
    const base = recommendHand(hand, spot);
    const adjustment = base === action ? `${action} stays the same as Balanced.` : `${base} → ${action} vs. Balanced.`;
    return `${tendency}: ${adjustment} ${SHIFT_REASONS[tendency][spot.scenario]}`;
  }
  if (action === "Fold") return spot.scenario === "open"
    ? "Outside this seat’s opening range. Let it go rather than entering a pot with a weak starting hand."
    : "Outside this preset’s defense. The opener has shown strength; save your chips for a better spot.";
  if (action === "Call") return "In this preset’s calling range. See a flop without building a 3-bet pot; avoid treating the hand as an automatic stack-off.";
  if (spot.scenario === "facing") return "In this preset’s 3-bet range. Re-raise rather than flat-call; this pure-action chart includes selected bluff candidates as well as value hands.";
  return "In this seat’s opening range. Raise when everyone before you has folded, rather than limping in.";
}
