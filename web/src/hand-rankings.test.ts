import assert from "node:assert/strict";
import test from "node:test";
import { encode, evaluate, handName } from "./engine";
import { HAND_RANKINGS } from "./HandRankings";

test("hand rankings guide covers all 10 hands in strict descending strength order", () => {
  assert.equal(HAND_RANKINGS.length, 10);

  const expectedCategories = [
    "Straight flush", // Royal flush is the highest straight flush in engine.handName
    "Straight flush",
    "Four of a kind",
    "Full house",
    "Flush",
    "Straight",
    "Three of a kind",
    "Two pair",
    "One pair",
    "High card",
  ];

  let previousScore = Infinity;
  for (let i = 0; i < HAND_RANKINGS.length; i++) {
    const item = HAND_RANKINGS[i];
    assert.equal(item.rank, i + 1);
    assert.equal(item.cards.length, 5);
    assert.equal(new Set(item.cards).size, 5, `${item.name} must use 5 distinct cards`);
    assert.ok(item.activeCount >= 1 && item.activeCount <= 5);

    const score = evaluate(item.cards.map(encode));
    assert.ok(
      score < previousScore,
      `${item.name} (${score}) must rank below previous hand (${previousScore})`,
    );
    previousScore = score;

    assert.equal(
      handName(item.cards),
      expectedCategories[i],
      `${item.name} example cards must evaluate as ${expectedCategories[i]}`,
    );
  }
});
