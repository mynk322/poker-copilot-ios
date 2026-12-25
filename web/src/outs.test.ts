import assert from "node:assert/strict";
import test from "node:test";
import { potClampNote, updateQuickAmounts } from "./betting";
import { analyze } from "./engine";
import { allInTable, describeRunout, hitChance, runouts } from "./outs";
import { act, deal, newSeats, startHand } from "./live";
import { parseQuickHand } from "./quick-entry";
import { exampleTable, newPlayer } from "./types";

const headsUp = (hero: string[], board: string[], range: string) => ({
  ...exampleTable(), hero, board: Array.from({ length: 5 }, (_, i) => board[i] ?? null), street: board.length - 2,
  players: [{ ...newPlayer(1), range }], dealer: 0, pot: 24, toCall: 0,
});
const exact = (hero: string[], board: string[], range: string) => {
  const result = analyze(headsUp(hero, board, range), 200, Math.random, true);
  assert.equal(result.breakdown.method, "exact");
  return { result, cards: runouts(hero, board, result) };
};
const names = (cards: { card: string }[]) => cards.map((x) => x.card).sort();

test("flush draw against a set: board-pairing hearts are dirty outs, the rest clean", () => {
  const { cards } = exact(["Ah", "5h"], ["Kh", "9h", "2c"], "KK");
  assert.equal(cards.length, 47);
  const outs = cards.filter((x) => x.out);
  assert.deepEqual(names(outs.filter((x) => x.kind === "dirty" && x.card[1] === "h")), ["2h"]);
  assert.equal(outs.filter((x) => x.kind === "clean" && x.card[1] === "h").length, 8);
  // Pairing the ace or five improves Hero but still loses to a set.
  assert.ok(outs.filter((x) => x.card[1] !== "h").every((x) => x.kind === "dirty"));
});

test("cards that only improve the board are not outs", () => {
  const cards = runouts(["Ah", "Kd"], ["Qs", "7c", "2d"], null);
  assert.deepEqual(names(cards.filter((x) => x.out)), ["Ac", "Ad", "As", "Kc", "Kh", "Ks"]);
});

test("a full house improving to quads is an out even as the board two-pairs", () => {
  const { cards } = exact(["2h", "2d"], ["2s", "Ks", "Kd", "7c"], "AA");
  const quads = cards.find((x) => x.card === "2c")!;
  assert.deepEqual([quads.out, quads.kind], [true, "clean"]);
});

test("turn heatmap marks the cards that flip a favourite behind", () => {
  const { result, cards } = exact(["As", "Ad"], ["Ks", "9h", "4c", "2d"], "KQs");
  assert.equal(cards.length, 46);
  assert.ok(result.equity > 0.5);
  const flips = cards.filter((x) => x.flips);
  // Villain's two remaining suits of KQ each need a king or queen.
  assert.ok(flips.length > 0);
  assert.ok(flips.every((x) => x.tone === "scare" && "KQ".includes(x.card[0])));
  assert.ok(cards.filter((x) => !x.flips).every((x) => x.tone !== "scare"));
});

test("cards that put a trailing Hero ahead are best cards, using the engine's next-card equity", () => {
  const { result, cards } = exact(["Qh", "Jh"], ["Th", "9c", "2d", "3s"], "AA");
  assert.ok(result.equity < 0.5);
  const nuts = cards.find((x) => x.card === "Ks")!;
  assert.deepEqual([nuts.tone, nuts.flips, nuts.kind], ["best", true, "clean"]);
  assert.equal(nuts.equity, result.breakdown.next.find((x) => x.card === "Ks")!.equity);
});

test("a runout that guarantees a split is not reported as a win", () => {
  const { result, cards } = exact(["2h", "3d"], ["Ts", "Js", "Qs", "Ks"], "99");
  assert.ok(result.equity < 0.5);
  const royal = cards.find((x) => x.card === "As")!;
  assert.deepEqual([royal.equity, royal.win, royal.tie, royal.split, royal.flips], [0.5, 0, 1, true, false]);
  assert.equal(describeRunout(royal), "split pot");
});

test("partial ties are reported apart from wins", () => {
  const { cards } = exact(["Ah", "Kd"], ["Qs", "Jc", "2d", "3s"], "AK,QQ");
  const brick = cards.find((x) => x.card === "4h")!;
  assert.ok(brick.tie! > 0 && brick.tie! < 1);
  assert.match(describeRunout(brick), /^you win [\d.]+% · split [\d.]+%/);
});

test("after calling an all-in four-bet the runout is counted with an assumed range", () => {
  const config = { players: 2, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "USD" };
  let h = startHand(config, 1, ["Ah", "5h"], newSeats(config));
  for (const [kind, to] of [["raise", 6], ["raise", 20], ["raise", 200], ["call", 0]] as const) h = act(h, kind, to);
  h = deal(h, ["Kh", "9h", "2c"]);
  assert.equal(h.seats[0].stack, 0);
  assert.throws(() => analyze(allInTable(h, false), 200, Math.random, true, false), /explicit ranges/);
  const result = analyze(allInTable(h, true), 200, Math.random, true, false, true);
  assert.equal(result.breakdown.next.length, 47);
  assert.ok(runouts(["Ah", "5h"], ["Kh", "9h", "2c"], result).every((x) => x.equity !== undefined));
});

test("an out that only reaches half through ties is dirty", () => {
  const { result } = exact(["Ah", "5h"], ["Kh", "9h", "2c"], "KK");
  const next = [{ card: "3h", equity: 0.56, win: 0.44, tie: 0.24 }];
  const card = runouts(["Ah", "5h"], ["Kh", "9h", "2c"], { equity: result.equity, breakdown: { ...result.breakdown, next } })
    .find((x) => x.card === "3h")!;
  assert.deepEqual([card.out, card.kind], [true, "dirty"]);
});

test("without engine results outs are listed but not classified", () => {
  const cards = runouts(["Ah", "5h"], ["Kh", "9h", "2c"], null);
  assert.ok(cards.every((x) => x.kind === undefined && x.tone === "neutral" && !x.flips));
  assert.equal(runouts(["Ah", "5h"], [], null).length, 0);
  assert.equal(runouts(["Ah", "5h"], ["Kh", "9h", "2c", "3d", "4d"], null).length, 0);
});

test("hit percentages match the exact card counts", () => {
  assert.equal(hitChance(9, 47, 1), 9 / 47);
  assert.equal(hitChance(9, 46, 1), 9 / 46);
  assert.ok(Math.abs(hitChance(9, 47, 2) - 0.3497) < 0.0001);
  assert.equal(hitChance(0, 47, 2), 0);
});

test("quick entry explains a pot raised to the legal minimum", () => {
  const low = parseQuickHand("QsQh BTN, pot 2, call 2");
  assert.ok(low.ok && low.table.pot > 2);
  assert.match(low.potNote!, /^Pot raised from \$2 to \$\d/);
  for (const input of ["QsQh BTN, pot 30, call 2", "QsQh BTN, call 2", "AsKd BTN, flop Kc8c8h, pot 8, call 8"]) {
    const spot = parseQuickHand(input);
    assert.ok(spot.ok);
    assert.equal(spot.potNote, undefined, input);
  }
});

test("confirming quick amounts under the minimum pot reports the clamp", () => {
  const table = { ...exampleTable(), street: 0, board: [null, null, null, null, null] };
  const next = updateQuickAmounts(table, { pot: 1, toCall: 8, stack: 200, bettingConfirmed: true });
  assert.ok(next.pot > 1);
  assert.ok(potClampNote(1, next));
  assert.equal(potClampNote(next.pot, next), undefined);
});
