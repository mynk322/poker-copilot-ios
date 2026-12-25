/** PokerEngine's heuristic model, plus explicit ranges and conservative guards
 * for histories a single action label cannot represent. The 169-class ordering
 * is from PreflopRanking.swift, not a solver-generated opening chart.
 */
import { evaluate } from "./evaluator";
import { bettingLimits, callPrice, chipStep, normalizedTable } from "./betting";
import { estimateFoldEquity, postflopRaiseEV } from "./fold-equity";
import { parseRange } from './ranges';
import { isTendency, money, seatPosition } from "./types";
import type { Player, Style, TableState, Tendency } from "./types";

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
const opens: Record<string, number> = {UTG:.12,'UTG+1':.14,'UTG+2':.16,'UTG+3':.18,LJ:.19,HJ:.23,CO:.29,BTN:.45,SB:.38,BB:1};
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
  // Web-only: a brand-new player. Plays many "pretty" hands, rarely raises, calls too much, seldom bluffs.
  Newbie: { vpip: 0.55, pfr: 0.04, three: 0.012, bet: 0.3, continues: 0.9 },
  Regular: { vpip: 0.21, pfr: 0.17, three: 0.06, bet: 0.42, continues: 0.55 },
  Tight: { vpip: 0.12, pfr: 0.09, three: 0.025, bet: 0.28, continues: 0.4 },
  Aggressive: { vpip: 0.32, pfr: 0.25, three: 0.1, bet: 0.55, continues: 0.6 },
  Loose: { vpip: 0.45, pfr: 0.22, three: 0.07, bet: 0.45, continues: 0.8 },
  Nit: { vpip: 0.10, pfr: 0.07, three: 0.018, bet: 0.22, continues: 0.3 },
  TAG: { vpip: 0.22, pfr: 0.18, three: 0.065, bet: 0.43, continues: 0.5 },
  LAG: { vpip: 0.36, pfr: 0.29, three: 0.12, bet: 0.59, continues: 0.63 },
  "Calling Station": { vpip: 0.52, pfr: 0.065, three: 0.018, bet: 0.24, continues: 0.94 },
  Maniac: { vpip: 0.62, pfr: 0.49, three: 0.22, bet: 0.78, continues: 0.74 },
  Passive: { vpip: 0.3, pfr: 0.08, three: 0.02, bet: 0.22, continues: 0.78 },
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
          if ((flush || completes > 0) && next < 4) return false;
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
/** How likely a brand-new player is to play a starting hand: it looks good, not how good it is. */
export function newbieWeight(cls: string) {
  const v = (r: string) => "23456789TJQKA".indexOf(r) + 2;
  const hi = v(cls[0]), lo = v(cls[1]), type = cls[2];
  if (!type) return 1; // any pair
  if (cls[0] === "A") return 1; // "I have an ace"
  if (hi >= 10 && lo >= 10) return 1; // two picture cards
  if (type === "s") return hi >= 9 || hi - lo <= 2 ? 1 : 0.6; // suited looks pretty
  if (hi >= 12) return lo >= 7 ? 0.8 : 0.35; // "a king!"
  if (hi - lo === 1 && lo >= 5) return 0.6; // connected
  return 0.12; // bored, wanted to see a flop
}
const BIG_HANDS = new Set(["AA", "KK", "QQ", "JJ", "AKs", "AKo", "AQs"]);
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
  const known = new Set([...hero, ...board]);
  if (player.range?.trim()) return parseRange(player.range).filter(c => !known.has(c.a) && !known.has(c.b));
  const fraction =
    action === "threeBet"
      ? p.three
      : action === "raised"
        ? Math.min(1, p.pfr * Math.min(table.players.length === 1 && pos === 'BTN' && seatPosition(table) === 'BB' && player.active ? .8 : opens[pos], .8) / .2)
        : action === "unknown" && (["SB", "BB"].includes(pos) || (table.players.length === 1 && pos === 'BTN'))
          ? 1
          : p.vpip;
  const newbie = player.style === "Newbie" && !(action === "unknown" && (["SB", "BB"].includes(pos) || (table.players.length === 1 && pos === "BTN")));
  const weights = newbie
    ? Object.fromEntries(ordering.map((c) => [c, ["raised", "threeBet", "fourBet", "squeeze"].includes(action) ? (BIG_HANDS.has(c) ? 1 : c === "TT" || c === "AQo" ? 0.5 : 0) : newbieWeight(c)]))
    : Object.fromEntries(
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
  const combos: Combo[] = [];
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
  const continued = board.length >= 4 && !isStation(player)
    ? narrow(combos, board, board.length === 4 ? 0.85 : 0.75)
    : combos;
  const value = keep === 1 ? continued : narrow(continued, board, keep);
  if (board.length !== 5 || !['bet','raised'].includes(player.action || '')) return value;
  const share = (player.style === "Newbie" || player.style === "Calling Station" || player.style === "Nit" ? .05 : Math.min(.42, .1 + p.bet * .4)) * (player.action === 'raised' ? .5 : 1);
  let missing = value.reduce((sum,c)=>sum+c.weight,0)*share/(1-share);
  const included = new Set(value.map(c=>[c.a,c.b].sort((a,b)=>a-b).join(':')));
  const extra = combos.filter(c=>!included.has([c.a,c.b].sort((a,b)=>a-b).join(':'))).sort((a,b)=>evaluate([...board,a.a,a.b])-evaluate([...board,b.a,b.b]));
  for(const c of extra) { if(missing<=0) break; const weight=Math.min(missing,c.weight); value.push({...c,weight}); missing-=weight; }
  return value;
}
const isStation = (p: Player) =>
  p.style === "Recreational" || p.style === "Newbie" || p.style === "Calling Station";
const sharedTendency = (players: Player[]) => {
  const style = players[0]?.style;
  return style && isTendency(style) && players.every(p => p.style === style) ? style : undefined;
};
const sizingRead: Record<Tendency, string> = {
  Nit: "Nit: Pressure their folds, but respect strong bets and raises.",
  TAG: "TAG: Use measured sizing in position and respect big raises.",
  LAG: "LAG: Value-bet solid hands and skip marginal bluffs.",
  "Calling Station": "Calling Station: Bet thinner and bigger for value; bluff less.",
  Maniac: "Maniac: Let them supply the aggression; avoid thin bluffs.",
};

export function decision(
  table: TableState,
  equity: number,
  hero: number[],
  board: number[],
  raiseAllowed = true,
) {
  table = normalizedTable(table);
  type Action = "Fold" | "Check" | "Call" | "Bet" | "Raise" | "All-in";
  const opponents = table.players.filter((p) => p.active),
    n = opponents.length,
    bb = table.bigBlind;
  const committed = table.committed || 0,
    currentBet = committed + table.toCall;
  const { call, pot, required } = callPrice(table);
  const limits = bettingLimits(table);
  const
    pos = seatPosition(table);
  const postOrder = [
    "SB",
    "BB",
    "UTG",
    "UTG+1",
    "UTG+2",
    "UTG+3",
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
  let exploit: string | undefined;
  let raiseEstimate: { raiseTo: number; foldEquity: number; raiseEV: number } | undefined;
  const result = (action: Action, amount: number, reason: string) => ({
    action,
    amount,
    reason,
    ...(exploit ? { exploit } : {}),
    ...raiseEstimate,
  });
  const checkFold = (reason: string) =>
    result(table.toCall > 0 ? "Fold" : "Check", 0, reason);
  const callNow = (reason: string) =>
    result(table.toCall >= table.stack ? "All-in" : "Call", call, reason);
  const raiseSize = (target: number) => {
    const floor = limits.minimum < limits.all ? roundUp(limits.minimum) : limits.minimum;
    const cap=limits.maximum>=limits.all ? limits.all : Math.max(floor,Math.floor(limits.maximum/chip+1e-9)*chip);
    const total = Math.min(cap, Math.max(round(target), floor));
    const allIn = limits.maximum >= limits.all && total - committed >= table.stack * 0.7;
    return { total, floor, cap, allIn };
  };
  const raise = (target: number, reason: string) => {
    if (!limits.canRaise) return table.toCall > 0 ? callNow("No legal raise can be called at these effective stacks; call only if the price is right.") : result("Check", 0, "Nobody can call a legal bet at these effective stacks.");
    const { total, floor, cap, allIn } = raiseSize(target);
    if (total < floor) return table.toCall > 0 ? callNow("No full legal raise fits the effective stack.") : result("Check", 0, "No full legal bet fits the effective stack.");
    const amount = total - committed;
    const why = total > limits.deepest ? reason+` The opponent is all-in at ${money(table,limits.deepest)}; chips above that are uncalled and returned. The displayed size preserves the full legal minimum.` : total < limits.all && total >= cap ? reason + " Capped at what the deepest opponent can match." : reason;
    return allIn
      ? result("All-in", table.stack, reason)
      : result(currentBet === 0 ? "Bet" : "Raise", amount, why);
  };
  const bet = (size: number, reason: string) => raise(committed + size, reason);
  if (!raiseAllowed || !limits.canRaise || table.toCall >= table.stack) {
    if (table.toCall === 0) return result("Check", 0, "Nobody can call more at these effective stacks.");
    return equity >= required ? callNow("With betting closed, estimated showdown equity covers the contestable price.") : checkFold("With betting closed, estimated showdown equity is below the contestable price.");
  }
  if (board.length === 0) {
    const pct = percentiles[handClass(hero[0], hero[1])],
      pair = rank(hero[0]) === rank(hero[1]),
      connector =
        hero[0] % 4 === hero[1] % 4 &&
        Math.abs(rank(hero[0]) - rank(hero[1])) <= 2;
    const playable = hero[0]%4===hero[1]%4 ? pct*(connector ? .6 : .85) : pct;
    const committing = table.toCall >= table.stack*.5;
    const limpers = opponents.filter((p) => p.preflop === "limped").length,
      three = opponents.find((p) => ['threeBet','fourBet','squeeze'].includes(p.preflop || '')),
      raiser = opponents.find((p) => p.preflop === "raised");
    if (three && table.toCall > 0) {
      const respectReraise = three.style === "Nit" || three.style === "TAG";
      if (respectReraise) exploit = `${three.style}: Continue with a stronger range against their re-raise.`;
      const premium = 0.026 + profiles[three.style].three * 0.1;
      const reraisers = opponents.filter(p=>['threeBet','fourBet','squeeze'].includes(p.preflop || '')).length;
      const need = required+(reraisers>1 ? .05 : 0)+(respectReraise ? .025 : 0);
      if (pct <= premium && equity >= .58 && reraisers===1 && !['fourBet','squeeze'].includes(three.preflop || ''))
        return raise(currentBet * 2.3, "A premium hand: re-raise for value.");
      if(committing && equity>=need) return callNow('The call commits most of your stack; estimated equity covers the contestable price.');
      if (
        (pct <= (respectReraise ? 0.045 : 0.065) + profiles[three.style].three * 0.15 &&
          table.toCall <= table.stack * 0.25 && equity>=need) ||
        (pair && reraisers===1 && table.toCall * 20 <= limits.effectiveStack)
      )
        return callNow(
          "Strong enough to continue against the re-raise with these stacks.",
        );
      return checkFold("Too weak to continue against a re-raise range.");
    }
    if (raiser) {
      const nit = raiser.style === "Nit";
      if (nit) exploit = "Nit: Give their narrow opening range extra credit.";
      else if (raiser.style === "LAG") exploit = "LAG: Defend a little wider when the price is right.";
      const p = profiles[raiser.style],
        valueCut = Math.max(0.025, p.pfr * 0.22, pos==='SB' && raiser.style==='Aggressive' && seatPosition(table,table.players.indexOf(raiser)+1)==='BTN' ? .07 : 0);
      if (pct <= valueCut && equity >= .55)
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
        (playable <= callCut && equity + (nit ? 0 : 0.04) >= required) ||
        (committing && equity>=required) ||
        (pos==='BB' && table.toCall<=table.stack*.1 && equity>=required+(nit ? .10 : .06)) ||
        (pair && table.toCall * 15 <= limits.effectiveStack) ||
        (connector && inPosition && table.toCall * 20 <= limits.effectiveStack && n >= 2)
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
    let openCut = (table.players.length===1 && pos==='BTN' ? .8 : opens[pos]) - 0.03 * limpers;
    const nitSteal = limpers === 0 && sharedTendency(opponents) === "Nit" && ["CO", "BTN", "SB"].includes(pos);
    if (nitSteal) openCut += 0.10;
    if ((table.stack + committed) / bb < 25) openCut *= 0.8;
    openCut = Math.max(0.06, openCut);
    if (playable <= openCut) {
      if (nitSteal) exploit = "Nit: Steal wider in late position against players who overfold.";
      return raise(
        bb * (limpers === 0 ? (pos === "SB" ? 3 : 2.5) : 3 + limpers),
        limpers ? "Isolate the limpers with a playable starting hand." : "This starting hand fits the model’s opening range for this position.",
      );
    }
    if (
      (limpers >= 2 && (pair || connector) && playable <= 0.55) ||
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
    stations = opponents.every(isStation),
    foldsOften = opponents.every(p => !isStation(p) && p.style !== "Maniac" && p.style !== "LAG"),
    tendency = sharedTendency(opponents),
    drawing = board.length !== 5;
  if (tendency) exploit = sizingRead[tendency];
  if (table.toCall > 0) {
    const raiseTarget = currentBet + (table.pot + table.toCall) * (stations ? 1 : 0.8);
    const size = raiseSize(raiseTarget);
    const raiseTo = size.allIn ? limits.all : size.total;
    raiseEstimate = {
      raiseTo,
      foldEquity: estimateFoldEquity(table, raiseTo),
      raiseEV: postflopRaiseEV(table, equity, raiseTo),
    };
    const improvesOnShowdown = raiseEstimate.raiseEV > Math.max(0, equity * (pot + call) - call);
    const bettors = opponents.filter(p => p.action === "bet" || p.action === "raised");
    const bettor = sharedTendency(bettors.length ? bettors : opponents.filter(p => p.action !== "called" && p.action !== "checked"));
    const facingRaise = bettors.some(p => p.action === "raised");
    const bigBet = required >= 0.25;
    const implied =
      drawing && outs >= 8 && (table.pot > 0 ? limits.effectiveStack / table.pot : 10) > 2
        ? board.length === 3
          ? 0.05
          : 0.03
        : 0;
    if (drawing && n === 1 && bettor === "Maniac" && equity >= 0.72) {
      exploit = "Maniac: Trap with strong hands and keep their bluffs in.";
      return callNow("Flat-call a strong hand rather than raising out their bluffs.");
    }
    const caution = bettor === "Nit" ? (bigBet || facingRaise ? .045 : .02)
      : bettor === "TAG" && (bigBet || facingRaise) ? .025
      : bettor === "Maniac" && !drawing && bigBet ? .03 : 0;
    if (bettor === "Nit" || (bettor === "TAG" && caution))
      exploit = `${bettor}: Give strong aggression extra credit before calling down.`;
    if (bettor === "Maniac" && caution)
      exploit = "Maniac: Skip thin call-downs against big river bets.";
    if (bettor === "LAG" && n === 1)
      exploit = "LAG: Keep their wider betting range in when your equity covers the call.";
    if (
      equity >= 0.72 + 0.05 * (n - 1) - (stations ? 0.07 : 0) + (bettor === "LAG" ? .06 : bettor === "Maniac" ? 0 : caution) &&
      improvesOnShowdown
    ) {
      if (!drawing && bettor === "Maniac")
        exploit = "Maniac: Raise strong hands for river value; there is no later street to trap.";
      return raise(
        raiseTarget,
        "Well ahead of their betting range: raise for value.",
      );
    }
    if (
      board.length === 3 &&
      n === 1 &&
      outs >= 12 &&
      equity >= (bettor === "Nit" && !facingRaise ? .35 : .4) &&
      foldsOften &&
      !(facingRaise && (bettor === "Nit" || bettor === "TAG")) &&
      limits.effectiveStack > table.toCall * 3 &&
      improvesOnShowdown
    )
      return raise(
        raiseTarget,
        `A ${outs}-card draw is a semi-bluff candidate, not a mandatory raise. The fold-adjusted raise estimate beats the showdown call estimate.`,
      );
    return equity + implied >= required + caution
      ? callNow(
          `Your estimated equity${implied ? " plus a draw’s implied odds" : ""} covers the price of calling.`,
        )
      : checkFold(caution && equity + implied >= required
        ? "The call is too thin once you allow for uncertainty in their strong betting range."
        : "Your estimated equity does not cover the price of calling.");
  }
  const valueThreshold = 0.6 * (2 / (n + 1)) ** 0.6 - (stations ? 0.05 : 0)
    + (tendency === "Nit" ? .035 : tendency === "LAG" ? -.025 : tendency === "TAG" && inPosition ? -.015 : 0);
  if (drawing && texture.wet && texture.connected && category([...hero,...board])===1 && n===1 && equity<.68)
    return result('Check',0,'A one-pair hand on this connected board benefits from pot control; checking avoids building a large pot against strong continues.');
  if (n === 1 && tendency === "Maniac" && drawing && !inPosition && !texture.wet && equity >= 0.74) {
    exploit = "Maniac: Check a strong hand to give them room to bluff.";
    return result("Check", 0, "Set a trap on this dry board instead of betting first.");
  }
  if (equity >= valueThreshold) {
    const edge=Math.max(0,Math.min(1,(equity-valueThreshold)/Math.max(.05,1-valueThreshold)));
    let fraction = board.length===5 ? .4+.35*edge : (texture.wet ? .55+.2*edge : .33+.25*edge);
    if (stations) fraction += board.length===5 ? .1 : .15;
    if (tendency === "Calling Station") fraction += .07;
    if (tendency === "Nit") fraction -= .05;
    if (tendency === "LAG") fraction += .04;
    if (tendency === "Maniac") fraction -= .04;
    if (n >= 3 && !stations) fraction -= .08;
    if (n>=3 && category([...hero,...board])===1 && drawing) fraction=Math.min(fraction,.33);
    return bet(
      table.pot * fraction,
      board.length===5 ? 'Bet for value against worse hands that can call; no draws remain on the river.' : texture.wet
        ? "Bet for value and charge draws on this coordinated board."
        : "Bet for value; weaker hands may call.",
    );
  }
  if (drawing && outs >= 8 && n <= 2 && foldsOften)
    return bet(
      table.pot * (tendency === "Nit" ? 0.60 : 0.55),
      `Semi-bluff with ${outs} potential improving outs and a chance to win now.`,
    );
  if (
    board.length === 3 &&
    table.aggressor &&
    n === 1 &&
    !texture.wet &&
    foldsOften &&
    equity >= (tendency === "Nit" ? .18 : tendency === "TAG" && inPosition ? .22 : .25)
  )
    return bet(
      table.pot * 0.33,
      "A small continuation bet can work on this dry board after raising preflop.",
    );
  if (!drawing && tendency === "Nit" && n === 1 && inPosition && table.aggressor &&
      opponents[0].action === "checked" && !texture.wet && equity <= .20) {
    const size = table.pot * .40;
    const bluff = bet(size, "");
    if (bluff.action === "Bet" && bluff.amount <= size + chip / 2) {
      exploit = "Nit: Use a small river bluff against their tendency to overfold.";
      const folds = bluff.amount / (table.pot + bluff.amount);
      return result("Bet", bluff.amount, `With little showdown value, this bluff needs ${(100 * folds).toFixed(0)}% folds to break even.`);
    }
  }
  return result(
    "Check",
    0,
    "Check and keep the pot controlled. There is no bet to call.",
  );
}
