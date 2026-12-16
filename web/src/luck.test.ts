import test from "node:test";
import assert from "node:assert/strict";
import { act, deal, foldToHero, nextHand, settle, startHand, validLive } from "./live";
import type { LiveHand } from "./live";
import { luckLine, luckTable, showdownEquity, summarise, winnersFromCards } from "./luck";
import type { Card } from "./types";

const config = { players: 3, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "CHIPS" };
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

/** Hero (button) shoves preflop, seat 1 calls, seat 2 folds; board is then dealt. */
function allInPreflop(hero: Card[], board: Card[]): LiveHand {
  let h = startHand(config, 0, hero);
  h = act(h, "raise", 200);
  h = act(h, "call");
  h = act(h, "fold");
  h = deal(h, board.slice(0, 3));
  h = deal(h, [board[3]]);
  h = deal(h, [board[4]]);
  return h;
}

test("equity of identical holdings splits; a finished board is all or nothing", () => {
  const [a, b] = showdownEquity([["Ah", "Kh"], ["Ad", "Kd"]], ["2c", "7s", "9c"]);
  near(a, b);
  near(a + b, 1);
  const [x, y] = showdownEquity([["Ah", "Ad"], ["Kc", "Kd"]], ["2c", "7s", "9c", "3d", "4h"]);
  near(x, 1);
  near(y, 0);
});

test("exact flop equity: set over set needs runner-runner or the case card", () => {
  const [top, bottom] = showdownEquity([["9h", "9d"], ["7c", "7d"]], ["9s", "7s", "2c"]);
  // Bottom set wins only with the last seven (1 out on 2 cards) or runner quads; it's small.
  assert.ok(bottom > 0.03 && bottom < 0.1, String(bottom));
  near(top + bottom, 1);
});

test("winners come from shown cards when everyone shows", () => {
  const h = allInPreflop(["Ks", "Kh"], ["2c", "7s", "9d", "Jh", "3c"]);
  const shown: (Card[] | null)[] = [null, ["As", "Ah"], null];
  assert.deepEqual(winnersFromCards(h, shown), null, "hero's cards aren't in `shown`; hero is not auto-included here");
  shown[0] = ["Ks", "Kh"];
  assert.deepEqual(winnersFromCards(h, shown), [1]);
});

test("AA vs KK all-in preflop: the loser was unlucky by exactly their equity share", () => {
  let h = allInPreflop(["As", "Ah"], ["Kc", "7s", "2d", "9h", "3c"]); // the king spikes
  h = { ...h, shown: [null, ["Kd", "Kh"], null] };
  h = settle(h, [1]);
  const s = summarise(h, h.shown!);
  assert.equal(s.showdown, true);
  assert.equal(s.street, 0);
  const heroEq = s.equity[0]!;
  assert.ok(heroEq > 0.8 && heroEq < 0.84, `AA vs KK ≈ 82%: ${heroEq}`);
  const rows = luckTable([s], 3);
  const hero = rows.find((r) => r.seat === 0)!;
  const villain = rows.find((r) => r.seat === 1)!;
  near(hero.luck, -heroEq * s.pot, 1e-6);
  near(hero.luck + villain.luck, 0, 1e-6);
  assert.equal(hero.badBeats, 1);
  assert.equal(villain.suckouts, 1);
  assert.equal(rows[0].seat, 1, "luckiest first");
  assert.match(luckLine(s, String)!, /Bad beat for you: 8\d% to win before the flop/);
});

test("folds before showdown carry no luck; estimated hero luck is flagged", () => {
  let h = startHand(config, 0, ["2c", "7d"]);
  h = foldToHero(h);
  h = act(h, "raise", 6);
  h = act(h, "fold");
  h = act(h, "fold");
  assert.equal(h.stage, "over");
  assert.equal(luckTable([summarise(h, [])], 3).length, 0);
  let g = allInPreflop(["Qs", "Qh"], ["2c", "7s", "9d", "Jh", "3c"]);
  g = settle(g, [0]);
  const s = summarise(g, [], 0.7);
  assert.equal(s.estimated[0], true);
  near(luckTable([s], 3)[0].luck, s.pot * 0.3, 1e-6);
});

test("the session carries across hands and survives storage", () => {
  let h = allInPreflop(["As", "Ah"], ["Kc", "7s", "2d", "9h", "3c"]);
  h = { ...h, shown: [null, ["Kd", "Kh"], null] };
  h = settle(h, [1]);
  const next = nextHand(h);
  assert.equal(next.session?.length, 1);
  const again = nextHand({ ...next, stage: "over", payouts: next.seats.map(() => 0) });
  assert.equal(again.session?.length, 2);
  assert.ok(validLive(JSON.parse(JSON.stringify(again))));
  const rows = luckTable(again.session!, 3);
  assert.equal(rows[0].name, "Seat 2");
});
