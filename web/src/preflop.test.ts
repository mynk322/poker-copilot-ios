import assert from "node:assert/strict";
import test from "node:test";
import {
  availableOpeners, availablePositions, comboCount, comboToCards, compareTendencyShift,
  EXPLOIT_TENDENCIES, HAND_CLASSES, handCategory,
  handExplanation, normalizeSpot, POSITIONS, recommendHand,
} from "./preflop";
import type { ExploitTendency, RangeSpot, TableSize } from "./preflop";
import { loadRangeHand } from "./preflop-live";
import { act, carrySession, legal, positionOf, validLive } from "./live";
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

test("tendencies adjust late opens without changing Balanced or opening calls", () => {
  const spot = opening("BTN");
  const delta = (tendency: ExploitTendency) => compareTendencyShift(spot, tendency).deltas.Raise;
  assert.ok(delta("Nit") > 0);
  assert.ok(delta("TAG") < 0 && delta("TAG") > delta("LAG"));
  assert.ok(delta("LAG") < 0);
  assert.ok(delta("Calling Station") < 0);
  assert.ok(delta("Maniac") < delta("LAG"));
  assert.equal(recommendHand("AJo", opening("UTG"), "Calling Station"), "Raise");
  assert.equal(recommendHand("J9o", spot, "Calling Station"), "Fold");
  for (const hand of HAND_CLASSES) {
    assert.equal(recommendHand(hand, spot, "Balanced"), recommendHand(hand, spot));
    for (const { id } of EXPLOIT_TENDENCIES) assert.notEqual(recommendHand(hand, spot, id), "Call");
  }
});

test("facing an open, reads distinguish tight ranges, value and blocker 3-bets", () => {
  const spot = facing("BTN", "CO");
  for (const [hand, tendency, action] of [
    ["JJ", "Nit", "Call"], ["A5s", "Nit", "Fold"],
    ["A5s", "TAG", "Call"], ["A4s", "TAG", "Raise"],
    ["88", "LAG", "Raise"], ["A3s", "LAG", "Raise"], ["K9s", "LAG", "Call"],
    ["KQo", "Calling Station", "Raise"], ["A5s", "Calling Station", "Fold"],
    ["KQo", "Maniac", "Raise"], ["A9o", "Maniac", "Call"], ["A5s", "Maniac", "Fold"],
  ] as const) assert.equal(recommendHand(hand, spot, tendency), action, `${tendency} ${hand}`);
  for (const { id } of EXPLOIT_TENDENCIES) {
    assert.equal(recommendHand("AA", spot, id), "Raise");
    for (const hand of HAND_CLASSES) assert.notEqual(recommendHand(hand, facing("SB", "CO"), id), "Call");
  }
});

test("shift totals count real combinations and report percentage-point deltas against Balanced", () => {
  const spot = opening("BTN");
  const shift = compareTendencyShift(spot, "TAG");
  assert.equal(shift.shiftedHands, 1);
  assert.equal(shift.shiftedCombos, 12);
  assert.equal(shift.deltas.Raise, -12 / 1326 * 100);
  assert.equal(shift.deltas.Fold, 12 / 1326 * 100);
  assert.equal(shift.deltas.Call, 0);
  assert.match(shift.reason, /disciplin/);
  assert.match(handExplanation("J9o", spot, "TAG"), /Raise → Fold/);
  assert.match(handExplanation("AA", spot, "TAG"), /Raise stays the same/);
  for (const [unchanged, tendency] of [[spot, "Balanced"], [opening("UTG"), "Nit"]] as const) {
    const empty = compareTendencyShift(unchanged, tendency);
    assert.equal(empty.shiftedHands, 0);
    assert.equal(empty.shiftedCombos, 0);
    assert.deepEqual(empty.deltas, { Raise: 0, Call: 0, Fold: 0 });
  }
});

test("the heads-up big blind is out of position and still 3-bets KJs facing a TAG open", () => {
  assert.equal(recommendHand("KJs", facing("BB", "SB", 2), "TAG"), "Raise");
  assert.equal(recommendHand("KJs", facing("BB", "SB"), "TAG"), "Call");
});

test("each class loads a concrete combo and invalid or empty selections are rejected", () => {
  assert.deepEqual(comboToCards("AA"), ["As", "Ah"]);
  assert.deepEqual(comboToCards("AKs"), ["As", "Ks"]);
  assert.deepEqual(comboToCards("AKo"), ["As", "Kh"]);
  for (const hand of HAND_CLASSES) {
    const [cards] = parseRange(comboToCards(hand).join(""));
    assert.ok(parseRange(hand).some(({ a, b }) => a === cards.a && b === cards.b));
  }
  assert.throws(() => comboToCards(""), RangeError);
  assert.throws(() => comboToCards("KAs"), RangeError);
});

test("loading a combo recreates first-in and facing-open decisions at every available seat", () => {
  const liveLabel = (size: TableSize, position: RangeSpot["position"]) =>
    size === 2 && position === "SB" ? "BTN/SB" : size === 6 && position === "UTG" ? "LJ" : position;
  for (const size of [2, 6, 9] as const) {
    for (const position of availablePositions(size, "open")) {
      const live = loadRangeHand("AKs", opening(position, size), "Nit");
      assert.ok(validLive(live));
      assert.equal(live.seats.length, size);
      assert.equal(live.toAct, 0);
      assert.equal(positionOf(live, 0), liveLabel(size, position));
      assert.equal(live.currentBet, 2);
      assert.deepEqual(live.hero, ["As", "Ks"]);
      assert.equal(live.seats[0].style, "Unknown");
      assert.ok(live.seats.slice(1).filter((s) => !s.folded).every((s) => s.style === "Nit"));
    }
    for (const position of availablePositions(size, "facing")) {
      for (const opener of availableOpeners(size, position)) {
        const live = loadRangeHand("QJo", facing(position, opener, size), "LAG");
        assert.ok(validLive(live));
        assert.equal(live.seats.length, size);
        assert.equal(live.toAct, 0);
        assert.equal(positionOf(live, 0), liveLabel(size, position));
        const raises = live.log.filter((a) => a.kind === "raise");
        assert.equal(raises.length, 1);
        assert.equal(raises[0].to, 5);
        assert.equal(positionOf(live, raises[0].seat), liveLabel(size, opener));
        assert.equal(live.seats[raises[0].seat].style, "LAG");
        assert.equal(live.seats.filter((s) => s.style !== "Unknown").length, 1);
        assert.ok(legal(live).toCall > 0);
      }
    }
  }
  assert.ok(loadRangeHand("AA", facing("BB", "SB", 2), "Balanced").seats.every((s) => s.style === "Unknown"));
  assert.throws(() => loadRangeHand("", opening("BTN"), "Balanced"), RangeError);
});

test("loading a range hand preserves prior session history in the persisted hand", () => {
  const finished = act(loadRangeHand("AA", opening("SB", 2), "Balanced"), "fold");
  const session = carrySession(finished);
  assert.equal(session.length, 1);
  const next = loadRangeHand("KJs", facing("BB", "SB", 2), "TAG", session);
  assert.deepEqual(next.session, session);
  assert.deepEqual(JSON.parse(JSON.stringify(next)).session, session);
  assert.deepEqual(loadRangeHand("KJs", opening("BTN"), "Balanced").session, []);
});
