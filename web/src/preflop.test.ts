import assert from "node:assert/strict";
import test from "node:test";
import {
  availableOpeners, availablePositions, comboCount, HAND_CLASSES, handCategory,
  handExplanation, normalizeSpot, POSITIONS, recommendHand,
} from "./preflop";
import type { RangeSpot, TableSize } from "./preflop";
import { parseRange } from "./ranges";

const opening = (position: RangeSpot['position'], size: TableSize = 6): RangeSpot => ({ size, position, scenario: "open", opener: "UTG" });
const facing = (position: RangeSpot['position'], opener: RangeSpot['opener'], size: TableSize = 6): RangeSpot => ({ size, position, scenario: "facing", opener });

test("the matrix contains each legal starting class once and all 1,326 combinations", () => {
  assert.equal(HAND_CLASSES.length, 169);
  assert.equal(new Set(HAND_CLASSES).size, 169);
  assert.equal(HAND_CLASSES.reduce((sum, hand) => sum + comboCount(hand), 0), 1326);
  assert.equal(HAND_CLASSES[0], "AA");
  assert.equal(HAND_CLASSES[1], "AKs");
  assert.equal(HAND_CLASSES[13], "AKo");
  assert.equal(HAND_CLASSES[168], "22");
  for (const hand of HAND_CLASSES) assert.equal(parseRange(hand).length, comboCount(hand));
});

test("every legal table, position, situation and opener yields a complete deterministic range", () => {
  for (const size of [2, 6, 9] as const) for (const scenario of ["open", "facing"] as const) {
    for (const position of availablePositions(size, scenario)) {
      for (const opener of scenario === "open" ? ["UTG"] as const : availableOpeners(size, position)) {
        const spot: RangeSpot = { size, position, scenario, opener };
        const counts = { Raise: 0, Call: 0, Fold: 0 };
        for (const hand of HAND_CLASSES) {
          const action = recommendHand(hand, spot);
          assert.ok(action in counts);
          assert.equal(recommendHand(hand, spot), action);
          assert.ok(handExplanation(hand, spot).length > 20);
          counts[action] += comboCount(hand);
        }
        assert.equal(counts.Raise + counts.Call + counts.Fold, 1326);
        assert.equal(recommendHand("AA", spot), "Raise");
        assert.equal(recommendHand("72o", spot), "Fold");
        if (scenario === "open" || position === "SB") assert.equal(counts.Call, 0);
      }
    }
  }
});

test("opening ranges widen with position, with tighter full-ring UTG and wider heads-up SB", () => {
  const range = (spot: RangeSpot) => HAND_CLASSES.filter(hand => recommendHand(hand, spot) === "Raise");
  const seats = ["UTG", "HJ", "CO", "BTN"] as const;
  for (let i = 1; i < seats.length; i++) {
    const previous = range(opening(seats[i - 1]));
    const next = range(opening(seats[i]));
    assert.ok(next.length > previous.length);
    assert.ok(previous.every(hand => next.includes(hand)));
  }
  assert.equal(recommendHand("66", opening("UTG", 6)), "Raise");
  assert.equal(recommendHand("66", opening("UTG", 9)), "Fold");
  assert.equal(recommendHand("Q5o", opening("SB", 6)), "Fold");
  assert.equal(recommendHand("Q5o", opening("SB", 2)), "Raise");
});

test("opener strength, blind discount and SB raise-or-fold change defense", () => {
  assert.equal(recommendHand("AJo", facing("BTN", "UTG")), "Fold");
  assert.equal(recommendHand("AJo", facing("BTN", "CO")), "Call");
  assert.equal(recommendHand("A5s", facing("SB", "BTN")), "Raise");
  assert.equal(recommendHand("88", facing("SB", "BTN")), "Fold");
  assert.equal(recommendHand("88", facing("BB", "BTN")), "Call");
  assert.equal(recommendHand("K8o", facing("BB", "UTG")), "Fold");
  assert.equal(recommendHand("K8o", facing("BB", "SB", 2)), "Call");
});

test("changing controls cannot leave an impossible position or opener selected", () => {
  assert.deepEqual(availablePositions(2, "open"), ["SB"]);
  assert.deepEqual(availablePositions(2, "facing"), ["BB"]);
  assert.ok(!availablePositions(6, "open").includes("BB"));
  assert.ok(!availablePositions(9, "facing").includes("UTG"));
  for (const size of [2, 6, 9] as const) for (const scenario of ["open", "facing"] as const) {
    for (const position of POSITIONS) for (const opener of POSITIONS) {
      const spot = normalizeSpot({ size, scenario, position, opener });
      assert.ok(availablePositions(size, scenario).includes(spot.position));
      if (scenario === "facing") assert.ok(availableOpeners(size, spot.position).includes(spot.opener));
      assert.deepEqual(normalizeSpot(spot), spot);
    }
  }
});

test("hand details distinguish pairs, suitedness, connectors and broadways", () => {
  for (const [hand, category] of [["AA", "Pocket pair"], ["A5s", "Suited ace"], ["AKo", "Offsuit ace"], ["KQs", "Suited broadway"], ["QJo", "Offsuit broadway"], ["76s", "Suited connector"], ["97s", "Suited one-gapper"], ["K2s", "Suited hand"], ["72o", "Offsuit hand"]]) {
    assert.equal(handCategory(hand), category);
  }
});
