/** Port of PokerEngine's range and decision model. Keep in sync with the Swift package.
 * The shared evaluator-generated 169-class ordering is from PreflopRanking.swift.
 * Supported inputs map 1:1; Monte Carlo values differ only by sampling error.
 */
import { evaluate } from "./engine";
import { bettingLimits, callPrice, chipStep, normalizedTable } from "./betting";
import { seatPosition } from "./types";
import type { Player, Style, TableState } from "./types";

const ordering =
  `AA KK QQ JJ TT 99 88 AKs 77 AQs AKo AJs ATs AQo AJo KQs 66 A9s ATo KJs A8s KTs KQo A7s A9o KJo 55 QJs K9s A6s A8o A5s KTo QTs A4s A7o K8s A3s QJo K9o A5o A6o Q9s JTs K7s A2s QTo 44 A4o K6s K8o Q8s K5s A3o J9s Q9o JTo K7o K4s A2o Q7s K6o J8s K3s T9s 33 Q8o Q6s K5o J9o K2s Q5s K4o T8s J7s Q4s Q7o T9o J8o K3o Q3s Q6o 98s T7s J6s K2o 22 Q2s Q5o J5s T8o J7o Q4o 97s J4s T6s J3s Q3o 98o T7o 87s J6o 96s J2s Q2o T5s J5o T4s 97o 86s J4o T6o 95s T3s 76s J3o 87o T2s 85s 96o J2o T5o 94s 75s T4o 86o 93s 65s 84s T3o 95o 92s 76o 74s T2o 85o 54s 64s 83s 94o 75o 82s 93o 73s 65o 53s 63s 84o 92o 43s 74o 54o 72s 64o 52s 62s 83o 42s 82o 73o 53o 63o 32s 43o 72o 52o 62o 42o 32o`.split(
    " ",
  );
const rank = (c: number) => Math.floor(c / 4) + 2;
const category = (cards: number[]) =>
  cards.length >= 5
    ? Math.floor(evaluate(cards) / 15 ** 5)
    : (() => {
        const counts = cards
          .map(rank)
          .map((r) => cards.filter((c) => rank(c) === r).length);
        return Math.max(...counts) >= 4
          ? 7
          : Math.max(...counts) >= 3
            ? 3
            : counts.filter((n) => n === 2).length >= 4
              ? 2
              : counts.some((n) => n === 2)
                ? 1
                : 0;
      })();
function straight(rs: number[]) {
  const s = new Set(rs);
  if (s.has(14)) s.add(1);
  for (let h = 14; h >= 5; h--)
    if ([0, 1, 2, 3, 4].every((d) => s.has(h - d))) return h;
  return 0;
}
export const handClass = (a: number, b: number) => {
  const hi = Math.max(rank(a), rank(b)),
    lo = Math.min(rank(a), rank(b));
  return (
    "23456789TJQKA"[hi - 2] +
    "23456789TJQKA"[lo - 2] +
    (hi === lo ? "" : a % 4 === b % 4 ? "s" : "o")
  );
};
const counts = ordering.map((c) =>
  c.length === 2 ? 6 : c.endsWith("s") ? 4 : 12,
);
const starts = counts.map((_, i) =>
  counts.slice(0, i).reduce((s, n) => s + n, 0),
);
const percentiles = Object.fromEntries(
  ordering.map((c, i) => [c, (starts[i] + counts[i]) / 1326]),
);
const profiles: Record<
  Style,
  { vpip: number; pfr: number; three: number; bet: number; continues: number }
> = {
  Unknown: { vpip: 0.26, pfr: 0.16, three: 0.06, bet: 0.45, continues: 0.6 },
  Recreational: {
    vpip: 0.48,
    pfr: 0.07,
    three: 0.02,
    bet: 0.3,
    continues: 0.85,
  },
  Regular: { vpip: 0.21, pfr: 0.17, three: 0.06, bet: 0.42, continues: 0.55 },
  Tight: { vpip: 0.12, pfr: 0.09, three: 0.025, bet: 0.28, continues: 0.4 },
  Aggressive: { vpip: 0.32, pfr: 0.25, three: 0.1, bet: 0.55, continues: 0.6 },
};
export function drawInfo(hero: number[], board: number[]) {
  const cards = [...hero, ...board],
    made = category(cards);
  const flush =
    board.length < 5 &&
    made < 5 &&
    [0, 1, 2, 3].some(
      (s) =>
        cards.filter((c) => c % 4 === s).length === 4 &&
        hero.some((c) => c % 4 === s),
    );
  const rs = cards.map(rank),
    br = board.map(rank);
  const completes =
    board.length < 5 && made < 4
      ? Array.from({ length: 13 }, (_, i) => i + 2).filter(
          (r) => !rs.includes(r) && straight([...rs, r]) > straight([...br, r]),
        ).length
      : 0;
  const outs =
    board.length >= 3 && board.length < 5
      ? Array.from({ length: 52 }, (_, i) => i).filter((c) => {
          if (cards.includes(c)) return false;
          const next = category([...cards, c]),
            boardNext = category([...board, c]);
          if (next <= made || next <= boardNext) return false;
          if (next === 1) {
            const pair = rank(
              [...cards, c].find(
                (x) =>
                  [...cards, c].filter((y) => rank(x) === rank(y)).length === 2,
              )!,
            );
            if (
              pair < Math.max(...br, rank(c)) ||
              !hero.some((h) => rank(h) === pair)
            )
              return false;
          }
          if (
            next === 2 &&
            !hero.some((h) => rank(h) === rank(c)) &&
            made !== 0
          )
            return false;
          return true;
        }).length
      : 0;
  return { flush, open: completes >= 2, outs };
}
export function textureInfo(board: number[]) {
  const ranks = [...new Set(board.map(rank))].sort((a, b) => a - b);
  const paired = ranks.length < board.length;
  const maxSuit = Math.max(
    0,
    ...[0, 1, 2, 3].map((s) => board.filter((c) => c % 4 === s).length),
  );
  const connected = ranks.some((r, i) => ranks[i + 2] - r <= 4);
  return {
    paired,
    maxSuit,
    connected,
    wet: maxSuit >= 3 || (maxSuit === 2 && connected) || (connected && !paired),
  };
}
export interface Combo {
  a: number;
  b: number;
  weight: number;
}
function narrow(combos: Combo[], board: number[], keep: number): Combo[] {
  const sorted = combos
    .map((c, i) => ({ c, i, score: evaluate([...board, c.a, c.b]) }))
    .sort((a, b) => a.score - b.score);
  const total = combos.reduce((n, c) => n + c.weight, 0);
  const cutoff = 1 - Math.max(0.05, Math.min(1, keep));
  let running = 0;
  const retained = new Set<number>();
  for (const { c, i } of sorted) {
    running += c.weight;
    // PokerEngine's range drawStrength preserves four-flushes and open-ended
    // draws, independently of the hero-only made-hand/outs analysis.
    const cards = [...board, c.a, c.b];
    const rs = cards.map(rank);
    const flushDraw = [0, 1, 2, 3].some(s => cards.filter(x => x % 4 === s).length === 4 && [c.a, c.b].some(x => x % 4 === s));
    const openDraw = !straight(rs) && Array.from({length: 13}, (_, r) => r + 2).filter(r => !rs.includes(r) && straight([...rs, r]) > straight([...board.map(rank), r])).length >= 2;
    if (running / total > cutoff || (board.length < 5 && (flushDraw || openDraw))) retained.add(i);
  }
  const narrowed = combos.filter((_, i) => retained.has(i));
  return narrowed.length ? narrowed : combos;
}
export function opponentRange(
  player: Player,
  seat: number,
  table: TableState,
  hero: number[],
  board: number[],
): Combo[] {
  const p = profiles[player.style],
    action = player.preflop || "unknown",
    pos = seatPosition(table, seat);
  const fraction =
    action === "threeBet"
      ? p.three
      : action === "raised"
        ? p.pfr
        : action === "unknown" && ["SB", "BB"].includes(pos)
          ? 1
          : p.vpip;
  const weights = Object.fromEntries(
    ordering.map((c, i) => [
      c,
      Math.max(0, Math.min(1, (fraction * 1326 - starts[i]) / counts[i])) *
        ((action === "called" || action === "limped") &&
        p.pfr / p.vpip > 0.5 &&
        percentiles[c] <= p.three
          ? 0.3
          : 1),
    ]),
  );
  const known = new Set([...hero, ...board]),
    combos: Combo[] = [];
  const nativeOrder = Array.from({ length: 52 }, (_, i) => (i % 13) * 4 + 'shcd'.indexOf('cdhs'[Math.floor(i / 13)]));
  for (let ai = 0; ai < 52; ai++)
    for (let bi = ai + 1; bi < 52; bi++) {
      const a = nativeOrder[ai], b = nativeOrder[bi];
      if (!known.has(a) && !known.has(b)) {
        const weight = weights[handClass(a, b)];
        if (weight > 0) combos.push({ a, b, weight });
      }
    }
  const keep =
    player.action === "bet"
      ? p.bet
      : player.action === "raised"
        ? p.bet * 0.5
        : player.action === "called"
          ? p.continues
          : 1;
  if (board.length < 3) return combos;
  const continued = board.length >= 4 && player.style !== "Recreational"
    ? narrow(combos, board, board.length === 4 ? 0.85 : 0.75)
    : combos;
  return keep === 1 ? continued : narrow(continued, board, keep);
}
export function decision(
  table: TableState,
  equity: number,
  hero: number[],
  board: number[],
) {
  table = normalizedTable(table);
  type Action = "Fold" | "Check" | "Call" | "Bet" | "Raise" | "All-in";
  const opponents = table.players.filter((p) => p.active),
    n = opponents.length,
    bb = table.bigBlind;
  const committed = table.committed || 0,
    currentBet = committed + table.toCall;
  const { call, required } = callPrice(table);
  const limits = bettingLimits(table);
  const
    pos = seatPosition(table);
  const postOrder = [
    "SB",
    "BB",
    "UTG",
    "UTG+1",
    "UTG+2",
    "LJ",
    "HJ",
    "CO",
    "BTN",
  ];
  const inPosition = table.players.every(
    (p, i) =>
      !p.active ||
      (table.players.length === 1 && table.dealer === 0) ||
      postOrder.indexOf(seatPosition(table, i + 1)) < postOrder.indexOf(pos),
  );
  const chip = chipStep(bb);
  const round = (x: number) => Number((Math.round(x / chip) * chip).toFixed(8));
  const roundUp = (x: number) => Number((Math.ceil(x / chip - 1e-9) * chip).toFixed(8));
  const result = (action: Action, amount: number, reason: string) => ({
    action,
    amount,
    reason,
  });
  const checkFold = (reason: string) =>
    result(table.toCall > 0 ? "Fold" : "Check", 0, reason);
  const callNow = (reason: string) =>
    result(table.toCall >= table.stack ? "All-in" : "Call", call, reason);
  const raise = (target: number, reason: string) => {
    if (!limits.canRaise) return table.toCall > 0 ? callNow("No legal raise can be called at these effective stacks; call only if the price is right.") : result("Check", 0, "Nobody can call a legal bet at these effective stacks.");
    const floor = limits.minimum < limits.all ? roundUp(limits.minimum) : limits.minimum;
    const total = Math.min(limits.maximum, Math.max(round(target), floor));
    if (total < floor) return table.toCall > 0 ? callNow("No full legal raise fits the effective stack.") : result("Check", 0, "No full legal bet fits the effective stack.");
    const amount = total - committed;
    const why = total < limits.all && total >= limits.maximum ? reason + " Capped at what the deepest opponent can match." : reason;
    return limits.maximum >= limits.all && amount >= table.stack * 0.7
      ? result("All-in", table.stack, reason)
      : result(currentBet === 0 ? "Bet" : "Raise", amount, why);
  };
  const bet = (size: number, reason: string) => raise(committed + size, reason);
  if (!limits.canRaise || table.toCall >= table.stack) {
    if (table.toCall === 0) return result("Check", 0, "Nobody can call more at these effective stacks.");
    return equity >= required ? callNow("With betting closed, estimated showdown equity covers the contestable price.") : checkFold("With betting closed, estimated showdown equity is below the contestable price.");
  }
  if (board.length === 0) {
    const pct = percentiles[handClass(hero[0], hero[1])],
      pair = rank(hero[0]) === rank(hero[1]),
      connector =
        hero[0] % 4 === hero[1] % 4 &&
        Math.abs(rank(hero[0]) - rank(hero[1])) <= 2;
    const limpers = opponents.filter((p) => p.preflop === "limped").length,
      three = opponents.find((p) => p.preflop === "threeBet"),
      raiser = opponents.find((p) => p.preflop === "raised");
    if (three && table.toCall > 0) {
      const premium = 0.026 + profiles[three.style].three * 0.1;
      if (pct <= premium)
        return raise(currentBet * 2.3, "A premium hand: re-raise for value.");
      if (
        (pct <= 0.065 + profiles[three.style].three * 0.15 &&
          table.toCall <= table.stack * 0.25) ||
        (pair && table.toCall * 20 <= table.stack)
      )
        return callNow(
          "Strong enough to continue against the re-raise with these stacks.",
        );
      return checkFold("Too weak to continue against a re-raise range.");
    }
    if (raiser) {
      const p = profiles[raiser.style],
        valueCut = Math.max(0.025, p.pfr * 0.22);
      if (pct <= valueCut)
        return raise(
          currentBet * (inPosition ? 3 : 3.8) +
            opponents.filter((p) => p.preflop === "called").length * currentBet,
          "Ahead of their raising range: 3-bet for value.",
        );
      let callCut = Math.min(
        pos === "BB" ? 0.42 : inPosition ? 0.22 : 0.15,
        Math.max(0.08, p.pfr * 1.4),
      );
      if (table.toCall > table.stack * 0.1) callCut *= 0.6;
      if (
        (pct <= callCut && equity + 0.04 >= required) ||
        (pair && table.toCall * 15 <= table.stack) ||
        (connector && inPosition && table.toCall * 20 <= table.stack && n >= 2)
      )
        return callNow(
          "This hand can continue against the raise at the current price and stack depth.",
        );
      return checkFold(
        "Outside a profitable continuing range against this player’s raise.",
      );
    }
    if (table.toCall === 0)
      return pct <= 0.15
        ? raise(
            bb * (3 + limpers),
            "A strong hand: raise for value and take the lead.",
          )
        : result("Check", 0, "Check your option and see a free flop.");
    const opens: Record<string, number> = {
      UTG: 0.12,
      "UTG+1": 0.14,
      "UTG+2": 0.16,
      LJ: 0.19,
      HJ: 0.23,
      CO: 0.29,
      BTN: 0.45,
      SB: 0.38,
      BB: 1,
    };
    let openCut = opens[pos] - 0.03 * limpers;
    if ((table.stack + committed) / bb < 25) openCut *= 0.8;
    openCut = Math.max(0.06, openCut);
    if (pct <= openCut)
      return raise(
        bb * (limpers === 0 ? (pos === "SB" ? 3 : 2.5) : 3 + limpers),
        "This starting hand is in your opening range for this position.",
      );
    if (
      (limpers >= 2 && (pair || connector) && pct <= 0.55) ||
      (pos === "SB" && limpers >= 1 && pct <= 0.5)
    )
      return callNow(
        "A cheap call with a hand that can flop well in a limped pot.",
      );
    return checkFold(
      "This starting hand is outside a profitable opening range here.",
    );
  }
  const { outs } = drawInfo(hero, board),
    texture = textureInfo(board),
    stations = opponents.every((p) => p.style === "Recreational"),
    foldsOften = opponents.every((p) => p.style !== "Recreational"),
    drawing = board.length !== 5;
  if (table.toCall > 0) {
    const implied =
      drawing && outs >= 8 && (table.pot > 0 ? table.stack / table.pot : 10) > 2
        ? board.length === 3
          ? 0.05
          : 0.03
        : 0;
    if (
      equity >= 0.72 + 0.05 * (n - 1) - (stations ? 0.07 : 0) &&
      table.stack > table.toCall
    )
      return raise(
        currentBet + (table.pot + table.toCall) * (stations ? 1 : 0.8),
        "Well ahead of their betting range: raise for value.",
      );
    if (
      board.length === 3 &&
      n === 1 &&
      outs >= 12 &&
      foldsOften &&
      table.stack > table.toCall * 3
    )
      return raise(
        currentBet + (table.pot + table.toCall) * 0.8,
        `A big ${outs}-out draw can improve or win the pot with a semi-bluff.`,
      );
    return equity + implied >= required
      ? callNow(
          `Your estimated equity${implied ? " plus a draw’s implied odds" : ""} covers the price of calling.`,
        )
      : checkFold("Your estimated equity does not cover the price of calling.");
  }
  const valueThreshold = 0.6 * (2 / (n + 1)) ** 0.6 - (stations ? 0.05 : 0);
  if (equity >= valueThreshold) {
    let fraction = texture.wet ? 0.7 : 0.45;
    if (board.length === 5) fraction = 0.65;
    if (stations) fraction += 0.15;
    if (n >= 3) fraction += 0.1;
    if (equity > 0.85 && texture.wet) fraction = Math.max(fraction, 0.75);
    return bet(
      table.pot * fraction,
      texture.wet
        ? "Bet for value and charge draws on this coordinated board."
        : "Bet for value; weaker hands may call.",
    );
  }
  if (drawing && outs >= 8 && n <= 2 && foldsOften)
    return bet(
      table.pot * 0.55,
      `Semi-bluff with ${outs} potential improving outs and a chance to win now.`,
    );
  if (
    board.length === 3 &&
    table.aggressor &&
    n === 1 &&
    !texture.wet &&
    foldsOften &&
    equity >= 0.25
  )
    return bet(
      table.pot * 0.33,
      "A small continuation bet can work on this dry board after raising preflop.",
    );
  return result(
    "Check",
    0,
    "Check and keep the pot controlled. There is no bet to call.",
  );
}
