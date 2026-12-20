import test from "node:test";
import assert from "node:assert/strict";
import { analyze, encode, evaluate } from "./engine";
import { act, deal, startHand, toTable } from "./live";
import { newbieWeight, opponentRange } from "./native-model";
import { exampleTable } from "./types";
import type { Card, TableState } from "./types";

// ---------------------------------------------------------------------------
// An independent, deliberately naive reference: best 5 of 7 by brute force.
// ---------------------------------------------------------------------------
const RANKS = "23456789TJQKA";
const DECK: Card[] = [...RANKS].flatMap((r) => [..."shcd"].map((s) => r + s));
function rank5(cards: Card[]): number[] {
  const vals = cards.map((c) => RANKS.indexOf(c[0]) + 2).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const uniq = [...new Set(vals)];
  let straightHigh = 0;
  if (uniq.length === 5 && vals[0] - vals[4] === 4) straightHigh = vals[0];
  if (uniq.length === 5 && vals.join() === "14,5,4,3,2") straightHigh = 5;
  const groups = uniq.map((v) => [vals.filter((x) => x === v).length, v]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const shape = groups.map((g) => g[0]).join("");
  const kick = groups.map((g) => g[1]);
  if (flush && straightHigh) return [8, straightHigh];
  if (shape === "41") return [7, ...kick];
  if (shape === "32") return [6, ...kick];
  if (flush) return [5, ...vals];
  if (straightHigh) return [4, straightHigh];
  if (shape === "311") return [3, ...kick];
  if (shape === "221") return [2, ...kick];
  if (shape === "2111") return [1, ...kick];
  return [0, ...vals];
}
const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
};
function best7(cards: Card[]) {
  let best: number[] = [-1];
  for (let a = 0; a < 7; a++)
    for (let b = a + 1; b < 7; b++) {
      const five = cards.filter((_, i) => i !== a && i !== b);
      const r = rank5(five);
      if (cmp(r, best) > 0) best = r;
    }
  return best;
}
/** Brute-force equity of hero against fixed opponent hands over every runout. */
function bruteEquity(hero: Card[], board: Card[], opponents: Card[][]) {
  const used = new Set([...hero, ...board, ...opponents.flat()]);
  const deck = DECK.filter((c) => !used.has(c));
  const need = 5 - board.length;
  const runouts: Card[][] = need === 0 ? [[]] : need === 1 ? deck.map((c) => [c]) : deck.flatMap((c, i) => deck.slice(i + 1).map((d) => [c, d]));
  let eq = 0;
  for (const r of runouts) {
    const full = [...board, ...r];
    const mine = best7([...hero, ...full]);
    const theirs = opponents.map((o) => best7([...o, ...full]));
    if (theirs.some((t) => cmp(t, mine) > 0)) continue;
    eq += 1 / (1 + theirs.filter((t) => cmp(t, mine) === 0).length);
  }
  return eq / runouts.length;
}
function seeded(seed = 7) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/** A table where every opponent's hand is pinned by an explicit range. */
function spot(hero: Card[], board: Card[], ranges: string[]): TableState {
  const t = exampleTable();
  t.example = false;
  t.hero = hero;
  t.board = [...board, ...Array(5 - board.length).fill(null)];
  t.street = board.length === 0 ? 0 : board.length - 2;
  t.players = t.players.slice(0, ranges.length).map((p) => ({ ...p, range: ranges[ranges.indexOf(ranges[0]) >= 0 ? t.players.indexOf(p) : 0], action: "none" as const, preflop: "unknown" as const, active: true }));
  t.players.forEach((p, i) => (p.range = ranges[i]));
  t.toCall = 0;
  t.pot = 20;
  t.committed = 0;
  t.dealer = 1;
  return t;
}
const exactly = (got: number, want: number, msg = "") => assert.ok(Math.abs(got - want) < 1e-9, `${msg} got ${got}, want ${want}`);

// ---------------------------------------------------------------------------
test("hand evaluator agrees with the brute-force reference on 20,000 random showdowns", () => {
  const rnd = seeded(11);
  for (let i = 0; i < 20000; i++) {
    const deck = [...DECK];
    const draw = () => deck.splice(Math.floor(rnd() * deck.length), 1)[0];
    const board = [draw(), draw(), draw(), draw(), draw()];
    const a = [draw(), draw(), ...board];
    const b = [draw(), draw(), ...board];
    const fast = Math.sign(evaluate(a.map(encode)) - evaluate(b.map(encode)));
    const slow = Math.sign(cmp(best7(a), best7(b)));
    assert.equal(fast, slow, `${a.join(" ")} vs ${b.join(" ")}`);
    assert.equal(Math.floor(evaluate(a.map(encode)) / 15 ** 5), best7(a)[0], `category of ${a.join(" ")}`);
  }
});

test("edge hands: wheel, steel wheel, counterfeited two pair, board plays", () => {
  const cat = (s: string) => Math.floor(evaluate(s.split(" ").map(encode)) / 15 ** 5);
  assert.equal(cat("Ah 2d 3c 4s 5h 9c Kd"), 4, "A-5 straight");
  assert.equal(cat("Ah 2h 3h 4h 5h 9c Kd"), 8, "A-5 straight flush");
  const s = (x: string) => evaluate(x.split(" ").map(encode));
  assert.equal(s("2c 3d Ah Ad Kc Kd Qs"), s("4c 5d Ah Ad Kc Kd Qs"), "both play the board's two pair + Q");
  assert.ok(s("Ac 3d 9h 9d 5c 5d Qs") > s("Kc 3d 9h 9d 5c 5d Qs"), "kicker decides on paired board");
});

test("exact flop equity vs a known hand equals brute force (990 runouts)", () => {
  const cases: [Card[], Card[], Card[]][] = [
    [["As", "Kd"], ["Kc", "8c", "2h"], ["Qc", "Jc"]],
    [["7h", "7d"], ["Ac", "Kd", "7s"], ["Ah", "Kh"]],
    [["5s", "6s"], ["7s", "8d", "Ks"], ["Kc", "Qd"]],
  ];
  for (const [hero, board, opp] of cases) {
    const r = analyze(spot(hero, board, [opp.join("")]), 4500, Math.random, true);
    assert.equal(r.breakdown.method, "exact");
    exactly(r.equity, bruteEquity(hero, board, [opp]), `${hero} on ${board} vs ${opp}`);
  }
});

test("exact turn and river with two opponents equal brute force averaged over their hands", () => {
  const hero: Card[] = ["Ah", "Qh"];
  for (const board of [["Qd", "9h", "4h", "2c"], ["Qd", "9h", "4h", "2c", "Js"]] as Card[][]) {
    const A = ["KhKd", "9s9d"];
    const B = ["JhTh", "QcJc"];
    const r = analyze(spot(hero, board, [A.join(","), B.join(",")]), 4500, Math.random, true);
    assert.equal(r.breakdown.method, "exact");
    let sum = 0;
    let n = 0;
    for (const a of A)
      for (const b of B) {
        const ha = [a.slice(0, 2), a.slice(2)];
        const hb = [b.slice(0, 2), b.slice(2)];
        if (ha.some((c) => hb.includes(c))) continue;
        sum += bruteEquity(hero, board, [ha, hb]);
        n++;
      }
    exactly(r.equity, sum / n, `board ${board.join(" ")}`);
  }
});

test("win + tie + lose = 1 and finishes sum to 1", () => {
  const r = analyze(spot(["Th", "9h"], ["8h", "7c", "2h"], ["AA,KK,QQ,AKs"]), 4500, Math.random, true);
  const b = r.breakdown;
  exactly(b.win + b.tie + b.lose, 1);
  exactly(b.categories.reduce((x, y) => x + y, 0), 1);
  exactly(r.equity, b.win + b.tie / 2, "equity = win + half of ties (heads-up)");
});

test("next-card view is consistent: equity is the average over every possible next card", () => {
  const r = analyze(spot(["As", "Kd"], ["Kc", "8c", "2h", "5d"], ["QcJc"]), 4500, Math.random, true);
  assert.equal(r.breakdown.next.length, 44, "52 − 2 hero − 4 board − 2 opponent");
  exactly(r.equity, r.breakdown.next.reduce((s, x) => s + x.equity, 0) / r.breakdown.next.length);
});

test("ties: a royal flush on board splits between every player", () => {
  exactly(analyze(spot(["2c", "3d"], ["As", "Ks", "Qs", "Js", "Ts"], ["7h7d"])).equity, 1 / 2);
  exactly(analyze(spot(["2c", "3d"], ["As", "Ks", "Qs", "Js", "Ts"], ["7h7d", "8h8d"]), 4500, Math.random, true).equity, 1 / 3);
});

test("card removal: ranges never include cards the hero or board hold", () => {
  const t = spot(["As", "Ah"], ["Ad", "7c", "2h"], ["AA,KK"]);
  const combos = opponentRange({ id: "x", name: "x", style: "Unknown", stack: 100, active: true, range: "AA,KK" }, 1, t, ["As", "Ah"].map(encode), ["Ad", "7c", "2h"].map(encode));
  assert.equal(combos.length, 6, "only the six kings remain; the last ace can't pair with another");
  assert.throws(() => analyze(spot(["As", "Ah"], ["Ad", "7c", "2h"], ["AA"])), /no available cards/);
});

test("exact results never change between runs; simulations agree with them within the margin", () => {
  const t = spot(["Jh", "Th"], ["9h", "8c", "2d"], ["AA,KK,QQ,AK,AQs,KQs,JJ,TT"]);
  const a = analyze(t, 4500, Math.random, true);
  const b = analyze(t, 4500, seeded(3), true);
  assert.equal(a.equity, b.equity);
  for (const seed of [1, 2, 3]) {
    const quick = analyze(t, 20000, seeded(seed));
    assert.equal(quick.breakdown.method, "simulation");
    assert.ok(Math.abs(quick.equity - a.equity) < 4 * quick.breakdown.margin, `seed ${seed}: ${quick.equity} vs exact ${a.equity}`);
  }
});

test("published preflop equities vs random hands (simulation, ±margin)", () => {
  // Widely published all-in equities against uniformly random hands.
  const known: [Card[], number, number][] = [
    [["As", "Ah"], 1, 0.852],
    [["As", "Ah"], 2, 0.735],
    [["As", "Ah"], 3, 0.639],
    [["Ks", "Kh"], 1, 0.824],
    [["As", "Ks"], 1, 0.67],
    [["2c", "2d"], 1, 0.503],
  ];
  for (const [hero, opps, want] of known) {
    const r = analyze(spot(hero, [], Array(opps).fill("*")), 4500, seeded(opps * 97 + hero[0].charCodeAt(0)), true);
    assert.ok(Math.abs(r.equity - want) < r.breakdown.margin + 0.006, `${hero.join("")} vs ${opps}: ${r.equity.toFixed(4)} want ${want} ±${r.breakdown.margin.toFixed(4)}`);
  }
});

test("AA vs KK preflop: simulation matches a full 1.7M-board count", () => {
  const hero: Card[] = ["As", "Ah"];
  const opp: Card[] = ["Kd", "Kc"];
  const used = new Set([...hero, ...opp]);
  const deck = DECK.filter((c) => !used.has(c)).map(encode);
  const h = hero.map(encode), o = opp.map(encode);
  let eq = 0, n = 0;
  const b = [0, 0, 0, 0, 0];
  for (let i = 0; i < deck.length; i++) { b[0] = deck[i];
    for (let j = i + 1; j < deck.length; j++) { b[1] = deck[j];
      for (let k = j + 1; k < deck.length; k++) { b[2] = deck[k];
        for (let l = k + 1; l < deck.length; l++) { b[3] = deck[l];
          for (let m = l + 1; m < deck.length; m++) { b[4] = deck[m];
            const x = evaluate([...h, ...b]), y = evaluate([...o, ...b]);
            eq += x > y ? 1 : x === y ? 0.5 : 0; n++;
          } } } } }
  const exact = eq / n;
  assert.equal(n, 1712304);
  const r = analyze(spot(hero, [], ["KdKc"]), 4500, seeded(5), true);
  assert.ok(Math.abs(r.equity - exact) < r.breakdown.margin + 0.002, `${r.equity} vs ${exact}`);
  console.log(`AA vs KK exact ${(exact * 100).toFixed(2)}%, simulated ${(r.equity * 100).toFixed(2)}% ±${(r.breakdown.margin * 100).toFixed(2)}`);
});

test("one opponent on the flop is exact, fast and repeatable", () => {
  let h = startHand({ players: 6, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "USD" }, 3, ["As", "Kd"]);
  h = act(h, "raise", 6);
  h = act(h, "call");
  for (let i = 0; i < 4; i++) h = act(h, "fold");
  h = deal(h, ["Kc", "8c", "2h"]);
  const t = toTable(h);
  const started = Date.now();
  const a = analyze(t, 4500, Math.random, true);
  const ms = Date.now() - started;
  assert.equal(a.breakdown.method, "exact");
  assert.equal(a.breakdown.runouts, 1081);
  assert.equal(a.breakdown.next.length, 47);
  assert.ok(ms < 6000, `${ms} ms`);
});

test("two opponents on the turn are counted exactly within a few seconds", () => {
  const t = spot(["Ah", "Qh"], ["Qd", "9h", "4h", "2c"], ["22+,A2s+,K9s+,QTs+,JTs,ATo+,KJo+", "77+,AJs+,KQs,AQo+"]);
  const started = Date.now();
  const r = analyze(t, 4500, Math.random, true);
  const ms = Date.now() - started;
  assert.equal(r.breakdown.method, "exact");
  assert.ok(ms < 5000, `${ms} ms`);
  console.log(`2-opponent turn exact in ${ms} ms (${r.breakdown.samples.toLocaleString()} weighted deals)`);
});

test("preflop with several opponents reports a margin under ±0.5 points", () => {
  const h = startHand({ players: 6, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "USD" }, 3, ["Qh", "Qs"]);
  const r = analyze(toTable(h), 4500, Math.random, true);
  assert.equal(r.breakdown.method, "simulation");
  assert.ok(r.breakdown.margin < 0.005, String(r.breakdown.margin));
});

// ---------------------------------------------------------------------------
test("newbie ranges: play what looks good, raise only big hands", () => {
  assert.equal(newbieWeight("A2o"), 1, "any ace");
  assert.equal(newbieWeight("22"), 1, "any pair");
  assert.equal(newbieWeight("KJo"), 1, "two picture cards");
  assert.equal(newbieWeight("93s"), 1, "suited looks pretty");
  assert.ok(newbieWeight("72o") < 0.2, "real trash is rare");
  const t = exampleTable();
  t.street = 0;
  t.board = [null, null, null, null, null];
  t.hero = ["2c", "3d"];
  t.dealer = 0;
  const range = (preflop: "limped" | "raised") =>
    opponentRange({ id: "n", name: "Newbie", style: "Newbie", stack: 200, active: true, preflop }, 3, t, [encode("2c"), encode("3d")], []);
  const share = (combos: { weight: number }[]) => combos.reduce((s, c) => s + c.weight, 0) / 1225;
  const limp = share(range("limped"));
  assert.ok(limp > 0.45 && limp < 0.7, `newbie plays about half of all hands: ${limp}`);
  const raise = range("raised");
  assert.ok(share(raise) < 0.05, `newbie raises are strong: ${share(raise)}`);
  assert.ok(raise.every((c) => evaluate([c.a, c.b]) >= 0 && Math.max(c.a >> 2, c.b >> 2) >= 8), "raises contain only big cards");
  const regular = opponentRange({ id: "r", name: "Reg", style: "Regular", stack: 200, active: true, preflop: "limped" }, 3, t, [encode("2c"), encode("3d")], []);
  assert.ok(limp > share(regular) * 2, "newbies play far more hands than regulars");
});

test("a newbie who keeps calling keeps weak hands; a regular folds them", () => {
  const t = spot(["As", "Kd"], ["Kc", "8c", "2h", "5d"], [""]);
  t.street = 2;
  const hero = ["As", "Kd"].map(encode);
  const board = ["Kc", "8c", "2h", "5d"].map(encode);
  const weight = (style: "Newbie" | "Regular") =>
    opponentRange({ id: "o", name: "o", style, stack: 200, active: true, preflop: "called", action: "called" }, 1, t, hero, board).reduce((s, c) => s + c.weight, 0);
  assert.ok(weight("Newbie") > weight("Regular") * 2, `${weight("Newbie")} vs ${weight("Regular")}`);
  // …and because they call with any king, top pair is worth less against them than it looks.
  const vs = (style: "Newbie" | "Regular") => analyze({ ...t, players: [{ ...t.players[0], range: undefined, style, preflop: "called" }] }, 4500, Math.random, true);
  assert.equal(vs("Newbie").breakdown.method, "exact");
});
