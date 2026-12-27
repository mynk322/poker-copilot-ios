import assert from "node:assert/strict";
import test from "node:test";
import { analyze } from "./engine";
import { act, deal, newSeats, startHand } from "./live";
import { runouts } from "./outs";
import { runoutPlan, streetSizing } from "./street-plan";
import { exampleTable, newPlayer } from "./types";

const config = { players: 4, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "USD" };
const sizingHand = (street: number, stack = 120, invested = 20) => {
  const h = startHand(config, 0, ["Ah", "5h"], newSeats(config));
  const stacks = [stack, 100, 45, 180];
  return { ...h, street, currentBet: 0, seats: h.seats.map((seat, i) => ({
    ...seat, stack: stacks[i], committed: 0, invested: i === 0 ? invested : 0, folded: i === 3,
  })) };
};
const closeTo = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≈ ${expected}`);

test("uses the pot and largest live opposing stack, capped by Hero's stack", () => {
  const plan = streetSizing(sizingHand(1));
  assert.deepEqual([plan.pot, plan.effectiveStack, plan.spr, plan.zone], [20, 100, 5, "medium"]);
  assert.equal(streetSizing(sizingHand(1, 60)).effectiveStack, 60);
  assert.deepEqual(
    [44.99, 45, 90, 90.01].map((stack) => streetSizing(sizingHand(1, stack, 15)).zone),
    ["low", "medium", "medium", "deep"],
  );
});

test("the same pot fraction gets the effective stack in over each remaining street", () => {
  const labels = [["Flop C-Bet", "Turn Barrel", "River Shove"], ["Turn Barrel", "River Shove"], ["River Bet / Shove"]];
  for (const street of [1, 2, 3]) {
    const plan = streetSizing(sizingHand(street));
    assert.deepEqual(plan.steps.map((x) => x.label), labels[street - 1]);
    const fraction = ((1 + 2 * plan.spr) ** (1 / (4 - street)) - 1) / 2;
    let currentPot = plan.pot;
    let stack = plan.effectiveStack;
    for (const step of plan.steps) {
      closeTo(step.potFraction, fraction);
      closeTo(step.bet, currentPot * fraction);
      closeTo(step.potAfterCall, currentPot + 2 * step.bet);
      closeTo(step.stackLeft, stack - step.bet);
      currentPot = step.potAfterCall;
      stack = step.stackLeft;
    }
    assert.equal(stack, 0);
    closeTo(currentPot, plan.pot + 2 * plan.effectiveStack);
  }
});

test("zero pot, an all-in, no live opponent and preflop have no postflop sizes", () => {
  for (const h of [
    sizingHand(1, 120, 0),
    sizingHand(1, 0),
    sizingHand(0),
    { ...sizingHand(1), seats: sizingHand(1).seats.map((s, i) => ({ ...s, folded: i !== 0 })) },
  ]) {
    const plan = streetSizing(h);
    assert.ok(Number.isFinite(plan.spr));
    assert.deepEqual(plan.steps, []);
  }
});

test("closed betting rounds start the sizing on the next street", () => {
  let h = startHand({ ...config, players: 2 }, 1, ["Ah", "5h"]);
  h = deal(act(act(h, "call"), "check"), ["Kh", "9h", "2c"]);
  h = act(act(h, "check"), "check");
  assert.equal(h.stage, "deal");
  assert.deepEqual(streetSizing(h).steps.map((x) => x.label), ["Turn Barrel", "River Shove"]);
  h = act(act(deal(h, ["3d"]), "check"), "check");
  assert.equal(h.stage, "deal");
  assert.deepEqual(streetSizing(h).steps.map((x) => x.label), ["River Bet / Shove"]);
  assert.equal(streetSizing({ ...h, street: 3 }).reason, "no-streets");
});

test("an unmatched river bet suppresses opening sizing whether Hero opened or is facing it", () => {
  for (const dealer of [0, 1]) {
    let h = startHand({ ...config, players: 2 }, dealer, ["Ah", "5h"]);
    h = deal(act(act(h, "call"), "check"), ["Kh", "9h", "2c"]);
    h = deal(act(act(h, "check"), "check"), ["3d"]);
    h = deal(act(act(h, "check"), "check"), ["4d"]);
    assert.ok(streetSizing(h).steps.length);
    h = act(h, "raise", 6);
    const plan = streetSizing(h);
    assert.equal(plan.reason, "unmatched");
    assert.deepEqual(plan.steps, []);
    assert.equal(plan.heroToCall, dealer === 0 ? 6 : 0);
  }
});

test("minimum betting floors short flop sizes and recalculates from the remaining stack", () => {
  const h = sizingHand(1, 5);
  const plan = streetSizing(h);
  assert.equal(plan.minBetFloored, true);
  assert.deepEqual(plan.steps.map((x) => x.bet), [2, 2, 1]);
  assert.deepEqual(plan.steps.map((x) => x.potAfterCall), [24, 28, 30]);
  assert.deepEqual(plan.steps.map((x) => x.stackLeft), [3, 1, 0]);
  const short = streetSizing(sizingHand(1, 1));
  assert.deepEqual(short.steps.map((x) => x.bet), [1]);
  assert.equal(short.steps[0].stackLeft, 0);
  const oneStreet = streetSizing(sizingHand(3, 1));
  assert.equal(oneStreet.minBetFloored, false);
});

test("every projected street reaches the big blind unless the remaining stack goes all-in", () => {
  for (const h of [sizingHand(1, 10, 4), sizingHand(1, 5), sizingHand(1, 1)]) {
    const plan = streetSizing(h);
    assert.equal(plan.minBetFloored, true);
    let stack = plan.effectiveStack;
    for (const step of plan.steps) {
      assert.ok(step.bet >= h.config.bigBlind || step.bet === stack);
      stack = step.stackLeft;
    }
    assert.equal(stack, 0);
  }
});

function exact(hero: string[], board: string[], range: string) {
  const result = analyze({
    ...exampleTable(), hero, board: Array.from({ length: 5 }, (_, i) => board[i] ?? null), street: board.length - 2,
    players: [{ ...newPlayer(1), range }], dealer: 0, pot: 24, toCall: 0,
  }, 200, Math.random, true);
  assert.equal(result.breakdown.method, "exact");
  return result;
}

test("flop and turn split evaluated cards by Round 9 tone and preserve its dirty outs", () => {
  const hero = ["Ah", "5h"];
  for (const board of [["Kh", "9h", "2c"], ["Kh", "9h", "2c", "3d"]]) {
    const result = exact(hero, board, "KK");
    const plan = runoutPlan(hero, board, result, "medium");
    assert.ok(plan?.kind === "next");
    const cards = runouts(hero, board, result);
    const groups = [
      [plan.clean, cards.filter((x) => x.equity !== undefined && x.tone !== "scare")],
      [plan.scary, cards.filter((x) => x.equity !== undefined && x.tone === "scare")],
    ] as const;
    assert.ok(plan.clean.dirtyOuts + plan.scary.dirtyOuts > 0);
    assert.equal(plan.unscored + plan.clean.count + plan.scary.count, 50 - board.length);
    for (const [summary, group] of groups) {
      assert.equal(summary.count, group.length);
      assert.equal(summary.cleanOuts, group.filter((x) => x.kind === "clean").length);
      assert.equal(summary.dirtyOuts, group.filter((x) => x.kind === "dirty").length);
      assert.ok(summary.sample.every((x) => group.some((y) => y.card === x.card)));
      if (group.length) {
        closeTo(summary.average!, group.reduce((sum, x) => sum + x.equity!, 0) / group.length);
        closeTo(summary.shift!, summary.average! - result.equity);
        assert.ok(summary.recommendation);
      }
    }
  }
});

test("a favorite gets distinct value and caution plans when a turn runout can flip it behind", () => {
  const hero = ["As", "Ad"];
  const board = ["Ks", "9h", "4c", "2d"];
  const plan = runoutPlan(hero, board, exact(hero, board, "KQs"), "low");
  assert.ok(plan?.kind === "next");
  assert.match(plan.clean.recommendation!, /value bet/);
  assert.match(plan.scary.recommendation!, /Check if you can/);
});

test("missing equity does not become a clean runout; river uses current equity", () => {
  const hero = ["As", "Ad"];
  const board = ["Ks", "9h", "4c", "2d", "3s"];
  const turn = board.slice(0, 4);
  const result = exact(hero, turn, "KQs");
  assert.equal(runoutPlan(hero, turn, null, "medium"), null);
  assert.equal(runoutPlan(hero, turn, { ...result, breakdown: { ...result.breakdown, next: [] } }, "medium"), null);
  const next = result.breakdown.next.find((x) => x.equity === 1)!;
  const partial = runoutPlan(hero, turn, { ...result, breakdown: { ...result.breakdown, next: [next] } }, "medium");
  assert.ok(partial?.kind === "next");
  assert.equal(partial.clean.count, 1);
  assert.equal(partial.scary.average, null);
  assert.equal(partial.scary.recommendation, null);
  assert.equal(partial.unscored, 45);
  const river = runoutPlan(hero, board, exact(hero, board, "KQs"), "deep");
  assert.ok(river?.kind === "river");
  assert.match(river.recommendation, /value bet/);
});
