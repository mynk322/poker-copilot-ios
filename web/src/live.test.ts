import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, deal, dealerForHeroPosition, foldToHero, legal, newSeats, nextHand, pot, positionOf, positionsFor, settle, startHand, toTable, validLive } from "./live";
import { normalizedTable } from "./betting";
import { analyze, encode } from "./engine";
import { decision } from "./native-model";
import { seatPosition, tableError } from "./types";
import { LiveTableView, updateStartingStacks } from "./LiveTable";

const config = { players: 6, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "USD" };

test("changing the initial buy-in updates untouched stacks without wiping custom stacks", () => {
  const seats = newSeats(config);
  seats[1].stack = 30;
  const updated = updateStartingStacks(seats, 100, new Set([seats[1].id]));
  assert.equal(updated[0].stack, 100);
  assert.equal(updated[1].stack, 30);
  const h = startHand({ ...config, buyIn: 100 }, 5, [null, null], updated);
  assert.equal(h.seats[1].buyIns, 1);
});

test("a custom setup stack stays edited after the buy-in matches it", () => {
  const seats = newSeats(config);
  seats[1].stack = 100;
  const edited = new Set([seats[1].id]);
  const matching = updateStartingStacks(seats, 100, edited);
  const updated = updateStartingStacks(matching, 50, edited);
  assert.equal(updated[0].stack, 50);
  assert.equal(updated[1].stack, 100);
  assert.deepEqual(updated[1].buyInAmounts, [50]);
});

test("a negative setup stack starts from zero before the automatic rebuy", () => {
  const seats = newSeats(config);
  seats[0].stack = -300;
  const h = startHand(config, 0, [null, null], seats);
  assert.equal(h.seats[0].stack, 200);
  assert.equal(h.seats[0].buyIns, 2);
  assert.ok(validLive(JSON.parse(JSON.stringify(h))));
});

function renderShowdown(h: ReturnType<typeof startHand>, hidden: boolean) {
  const noop = () => {};
  return renderToStaticMarkup(createElement(LiveTableView, {
    h, hidden, onLive: noop, onUndo: noop, canUndo: false, result: null,
    loading: false, refining: false, error: "", onAssume: null, onNextHand: noop,
    onSettings: noop, onReset: noop, onSave: noop, onHide: noop, notify: noop,
    onQuickEntry: noop,
  }));
}

test("showdown labels describe hidden hero cards without naming them", () => {
  const h = startHand({ ...config, players: 2 }, 0, ["As", "Kd"]);
  h.stage = "showdown";
  const view = (hidden: boolean) => renderShowdown(h, hidden);
  assert.match(view(true), /aria-label="My cards: hidden\. Edit"/);
  assert.doesNotMatch(view(true), /My cards: As Kd/);
  assert.match(view(false), /aria-label="My cards: As Kd\. Edit"/);
});

test("showdown preselects the winner for the current cards or waits for a manual choice", () => {
  const h = startHand({ ...config, players: 2 }, 0, ["As", "Ah"]);
  h.stage = "showdown";
  h.street = 3;
  h.board = ["2c", "3d", "4h", "9s", "Jd"];
  h.shown = [null, ["Ks", "Kh"]];
  assert.match(renderShowdown(h, false), /aria-pressed="true">Me<small>/);
  h.hero = ["Qs", "Qh"];
  assert.match(renderShowdown(h, false), /aria-pressed="true">Seat 2<small>/);
  h.shown = [null, null];
  assert.match(renderShowdown(h, false), /class="primary-button full-width big" disabled="">Award/);
});

test("six-handed hand posts blinds and starts with the seat after the big blind", () => {
  const h = startHand(config, 3);
  assert.equal(positionOf(h, 3), "BTN");
  assert.equal(positionOf(h, 4), "SB");
  assert.equal(positionOf(h, 5), "BB");
  assert.equal(h.seats[4].committed, 1);
  assert.equal(h.seats[5].committed, 2);
  assert.equal(pot(h), 3);
  assert.equal(h.toAct, 0); // hero is UTG/LJ
  assert.equal(positionOf(h, 0), seatPosition(toTable(h), 0));
});

test("hero position picker maps every label back to that position", () => {
  for (let count = 2; count <= 10; count++)
    for (const label of positionsFor(count)) {
      const h = startHand({ ...config, players: count }, dealerForHeroPosition(count, label));
      assert.equal(positionOf(h, 0), label, `${count} players, ${label}`);
    }
});

test("heads-up: button posts the small blind, acts first preflop and last postflop", () => {
  let h = startHand({ ...config, players: 2 }, 0);
  assert.equal(h.seats[0].committed, 1);
  assert.equal(h.toAct, 0);
  h = act(h, "call");
  assert.equal(h.toAct, 1, "big blind gets the option");
  h = act(h, "check");
  assert.equal(h.stage, "deal");
  h = deal(h, ["2c", "7d", "Ks"]);
  assert.equal(h.toAct, 1, "big blind acts first after the flop");
});

test("a raise reopens action and the round closes only when bets match", () => {
  let h = startHand(config, 3); // hero UTG
  h = act(h, "raise", 6);
  assert.equal(h.currentBet, 6);
  h = act(h, "fold"); // seat 1
  h = act(h, "call"); // seat 2
  h = act(h, "raise", 20); // seat 3 BTN 3-bets
  h = act(h, "fold"); // SB
  h = act(h, "fold"); // BB
  assert.equal(h.toAct, 0, "action back on the hero");
  const t = normalizedTable(toTable(h));
  assert.equal(t.toCall, 14);
  assert.equal(t.minRaise, 34);
  assert.equal(t.players[2].preflop, "squeeze", "3-bet over a caller is a squeeze");
  assert.equal(t.players[1].preflop, "called");
  h = act(h, "call");
  h = act(h, "call");
  assert.equal(h.stage, "deal");
  assert.equal(pot(h), 63);
});

test("heads-up short big blind only requires matching its actual all-in", () => {
  const c = { ...config, players: 2 };
  const seats = newSeats(c);
  seats[1].stack = 0.5;
  const runout = startHand(c, 0, [null, null], seats);
  assert.equal(runout.stage, "deal");
  assert.equal(runout.toAct, null);
  seats[1].stack = 1.5;
  const call = startHand(c, 0, [null, null], seats);
  assert.equal(call.toAct, 0);
  assert.equal(legal(call).toCall, 0.5);
  assert.equal(act(call, "call").stage, "deal");
});

test("fold-to-hero skips opponents; a fold with a free check is recorded as a check", () => {
  let h = startHand(config, 0); // hero BTN, seat 3 UTG
  h = foldToHero(h);
  assert.equal(h.toAct, 0);
  assert.equal(h.seats.filter((s) => s.folded).length, 3);
  h = act(h, "raise", 5);
  h = act(h, "fold");
  h = act(h, "call");
  h = deal(h, ["Ah", "8d", "3c"]);
  assert.equal(h.toAct, 2, "big blind first postflop");
  h = act(h, "fold");
  assert.equal(h.log.at(-1)?.kind, "check");
});

test("everyone folding awards the pot and the next hand moves the button", () => {
  let h = startHand(config, 3);
  h = act(h, "raise", 6);
  for (let i = 0; i < 5; i++) h = act(h, "fold");
  assert.equal(h.stage, "over");
  assert.equal(h.seats[0].stack, 203);
  const next = nextHand(h, ["As", "Ad"]);
  assert.equal(next.dealer, 4);
  assert.equal(next.handNo, 2);
  assert.deepEqual(next.hero, ["As", "Ad"]);
  assert.equal(next.seats[0].stack, 201, "hero is now the big blind");
});

test("a live fold-out win can pass card validation for saving without advisor opponents", () => {
  let h = startHand(config, 3, ["As", "Kd"]);
  h = act(h, "raise", 6);
  for (let i = 0; i < 5; i++) h = act(h, "fold");
  assert.deepEqual(h.winners, [0]);
  const table = toTable(h);
  assert.notEqual(tableError(table), "");
  assert.equal(tableError(table, false), "");
  assert.notEqual(tableError({ ...table, hero: ["As", null] }, false), "");
});

test("all-in run-out skips betting and side pots pay the right players", () => {
  let h = startHand({ ...config, players: 3 }, 0, [null, null]);
  h.seats[1].stack = 49; // SB has 50 total
  h = act(h, "raise", 200); // hero BTN all-in
  h = act(h, "call"); // SB all-in for 50
  h = act(h, "call"); // BB calls 200
  assert.equal(h.stage, "deal");
  h = deal(h, ["2c", "3d", "4h"]);
  assert.equal(h.stage, "deal", "no one can bet: straight to the turn");
  h = deal(h, ["9s"]);
  h = deal(h, ["Jd"]);
  assert.equal(h.stage, "showdown");
  h = settle(h, [1]); // short stack wins the main pot only
  assert.equal(h.seats[1].stack, 150);
  assert.equal(h.seats[0].stack + h.seats[2].stack, 300, "side pot split between the other two");
  assert.equal(h.seats.reduce((s, x) => s + x.stack, 0), 450);
});

test("legal sizes follow the last full raise", () => {
  let h = startHand(config, 3);
  h = act(h, "raise", 7);
  const rules = legal(h);
  assert.equal(rules.minTo, 12);
  assert.equal(rules.toCall, 7);
});

test("shown hands award each side pot to the best eligible player", () => {
  let h = startHand({ ...config, players: 3 }, 0, ["Ks", "Kh"]);
  h.seats[1].stack = 49;
  h = act(h, "raise", 200);
  h = act(h, "call");
  h = act(h, "call");
  h = deal(deal(deal(h, ["2c", "3d", "4h"]), ["9s"]), ["Jd"]);
  h.shown = [null, ["As", "Ah"], ["Qs", "Qh"]];
  assert.deepEqual(settle(h, [1]).payouts, [300, 150, 0]);
});

test("short all-in raises reopen action only when the increase faced is a full raise", () => {
  const c = { ...config, players: 5 };
  for (const secondAllIn of [9, 10]) {
    let h = startHand(c, 2);
    h.seats[2].stack = 8;
    h.seats[3].stack = secondAllIn - 1;
    h = act(h, "raise", 6);
    h = act(h, "call");
    h = act(h, "raise", 8);
    h = act(h, "raise", secondAllIn);
    assert.equal(h.toAct, 4);
    assert.equal(legal(h).canRaise, true, "the big blind has not acted");
    h = act(h, "fold");
    assert.equal(h.toAct, 0);
    assert.equal(legal(h).toCall, secondAllIn - 6);
    assert.equal(legal(h).canRaise, secondAllIn === 10);
  }
});

test("advisor recommends a legal call or fold when a short all-in does not reopen raising", () => {
  const c = { ...config, players: 4 };
  let h = startHand(c, 1, ["As", "Ah"]);
  h.seats[1].stack = 8;
  h = act(h, "raise", 6);
  h = act(h, "raise", 8);
  h = act(h, "call");
  h = act(h, "fold");
  assert.equal(h.toAct, 0);
  const rules = legal(h);
  assert.equal(rules.canRaise, false);
  const table = toTable(h);
  const hero = [encode("As"), encode("Ah")];
  assert.equal(decision(table, 0.8, hero, []).action, "Raise");
  const call = decision(table, 0.8, hero, [], rules.canRaise);
  assert.equal(call.action, "Call");
  assert.equal(call.amount, rules.toCall);
  assert.equal(decision(table, 0, hero, [], rules.canRaise).action, "Fold");
});

test("live tables are valid advisor input and persist", () => {
  let h = startHand(config, 3, ["As", "Kd"]);
  h = act(h, "raise", 6);
  h = act(h, "call");
  for (let i = 0; i < 4; i++) h = act(h, "fold");
  h = deal(h, ["Kc", "8c", "8h"]);
  h = act(h, "check");
  h = act(h, "raise", 10); // seat 1 bets
  const t = toTable(h);
  assert.equal(t.players[0].action, "bet");
  assert.equal(t.aggressor, true);
  const result = analyze(t, 300);
  assert.ok(["Call", "Raise", "Fold"].includes(result.action));
  assert.ok(validLive(JSON.parse(JSON.stringify(h))));
});

test("a mistaken buy-in can be removed, but never below the chips actually held", async () => {
  const { rebuy, removeBuyIn, canRemoveBuyIn } = await import("./live");
  let h = startHand({ ...config, players: 3 }, 0);
  assert.equal(canRemoveBuyIn(h, 0), false, "the first buy-in can't be removed");
  h = rebuy(h, 0);
  assert.equal(canRemoveBuyIn(h, 0), true);
  h = removeBuyIn(h, 0);
  assert.equal(h.seats[0].buyIns, 1);
  assert.equal(h.seats[0].stack, 200, "button posts nothing three-handed");
  h = rebuy(h, 0);
  h.seats[0].stack = 150; // lost chips since the rebuy
  assert.equal(canRemoveBuyIn(h, 0), false);
  assert.equal(removeBuyIn(h, 0), h);
});

test("a second buy-in adds chips and is counted; busted seats rebuy on the next hand", async () => {
  const { rebuy, net } = await import("./live");
  let h = startHand({ ...config, players: 3 }, 0);
  h = rebuy(h, 1);
  assert.equal(h.seats[1].buyIns, 2);
  assert.equal(h.seats[1].stack, 199 + 200);
  assert.equal(net(h, 1), 0, "posting a blind is not a loss until the hand ends");
  h.seats[2].stack = 0;
  h.stage = "over";
  const next = nextHand(h);
  assert.equal(next.seats[2].buyIns, 2);
});

test("settings changes preserve each deposit and remove the actual last buy-in", async () => {
  const { rebuy, net, removeBuyIn, totalBuyIns } = await import("./live");
  const c = { ...config, players: 3 };
  let h = rebuy(startHand(c, 0), 0);
  h = startHand({ ...c, buyIn: 500 }, 0, [null, null], h.seats);
  assert.equal(totalBuyIns(h.seats[0], h.config.buyIn), 400);
  assert.equal(net(h, 0), 0);
  h = removeBuyIn(h, 0);
  assert.equal(h.seats[0].stack, 200);
  assert.equal(net(h, 0), 0);
  h = rebuy(h, 0);
  assert.equal(totalBuyIns(h.seats[0], h.config.buyIn), 700);
  assert.ok(validLive(h));
});
