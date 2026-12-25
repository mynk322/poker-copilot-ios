import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PostSessionLeaks } from "./PostSessionLeaks";
import { findSessionLeaks } from "./leak-finder";
import { drillRaiseTo, evaluateLeakDrillSpot, isDrillDecision } from "./leak-drills";
import { allSprintSpecsAsSpots, buildTargetedQuickDrillSprint, evaluateQuickDrillSpot, evDeltaBB } from "./quick-drill";
import { recapTopLeak } from "./session-recap";
import type { SavedHand } from "./types";

const spots = allSprintSpecsAsSpots();
const preflop = spots.find((spot) => spot.id === "sprint:pf-bb-trash")!;
const river = spots.find((spot) => spot.id === "sprint:rv-busted-draw")!;
const hand = (id: string, patch: Partial<SavedHand> = {}): SavedHand => ({
  id, date: "2026-05-20T12:00:00Z", tags: [], note: "", table: river.table,
  actualAction: "Call", advice: { action: "Fold", amount: 0, reason: "" }, ...patch,
});

test("finds and ranks reviewed mismatches with EV in BB and exact saved replay", () => {
  const a = hand("a"), b = hand("b"), match = hand("match", { actualAction: "Fold" });
  const pre = hand("pre", { table: preflop.table });
  const leaks = findSessionLeaks([b, pre, match, a, hand("unreviewed", { actualAction: undefined })]);
  const [top] = leaks;
  assert.equal(leaks.length, 2);
  assert.equal(top.title, "Call instead of Fold");
  assert.equal(top.street, 3);
  assert.equal(top.mistakes, 2);
  assert.equal(top.reviewed, 3);
  assert.equal(top.fallbackCount, 0);
  assert.equal(top.hand, a);
  assert.deepEqual(top.spot?.table, a.table);
  const evaluation = evaluateLeakDrillSpot(top.spot!, { trials: 2500 });
  assert.equal(top.estimatedBB, -evDeltaBB(evaluation, "Call") * 2);
  assert.ok(top.estimatedBB > leaks[1].estimatedBB);
  assert.match(recapTopLeak(top, {}), /\+\d+\.\d{2} BB estimated/);
  assert.match(recapTopLeak(top, { "saved:a": { attempts: 2, correct: 2, streak: 2 } }), /Patched in drills/);
});

test("ignores matching and unreviewable hands, with an empty report and recoverable worker error UI", () => {
  assert.deepEqual(findSessionLeaks([]), []);
  assert.deepEqual(findSessionLeaks([
    hand("match", { actualAction: "Fold" }),
    hand("no advice", { advice: undefined }),
    hand("no play", { actualAction: undefined, tags: ["Mistake"] }),
  ]), []);
  const ui = (report: { leaks: ReturnType<typeof findSessionLeaks>; error?: boolean }) =>
    renderToStaticMarkup(createElement(PostSessionLeaks, { report, onDrill: () => {} }));
  assert.match(ui({ leaks: [] }), /No leaks found/);
  assert.match(ui({ leaks: [], error: true }), /Could not analyze these hands/);
  assert.match(ui({ leaks: findSessionLeaks([hand("live")]) }), /Drill This Leak Now/);
});

test("does not flag Call and All-in as different when calling commits the whole stack", () => {
  const table = { ...river.table, toCall: 0, stack: river.table.toCall };
  const call = { action: "Call", amount: table.stack, reason: "" } as const;
  const allIn = { ...call, action: "All-in" } as const;
  const called = hand("called", { table, advice: allIn, actualAction: "Call" });
  const shoved = hand("shoved", { table, advice: call, actualAction: "All-in" });
  assert.deepEqual(findSessionLeaks([called, shoved]), []);
  const [leak] = findSessionLeaks([shoved, hand("folded", { table, advice: call, actualAction: "Fold" })]);
  assert.equal(leak.mistakes, 1);
  assert.equal(leak.reviewed, 2);
  assert.equal(findSessionLeaks([{ ...shoved, table: river.table }]).length, 1);
});

test("uses a bounded benchmark for unplayable or unpriceable hands and prefers a playable representative", () => {
  const missing = hand("a", { table: { ...river.table, hero: [null, null] } });
  const badRange = hand("range", { table: { ...river.table, players: river.table.players.map((p) =>
    p.active ? { ...p, range: "invalid" } : p) } });
  const [unplayable] = findSessionLeaks([missing, badRange]);
  assert.equal(unplayable.estimatedBB, 2);
  assert.equal(unplayable.fallbackCount, 2);
  assert.equal(unplayable.spot, undefined);
  const playable = hand("z", { table: river.table });
  const [mixed] = findSessionLeaks([missing, playable]);
  assert.equal(mixed.spot?.id, "saved:z");
  const [unsupported] = findSessionLeaks([hand("all-in", { actualAction: "All-in" })]);
  assert.equal(unsupported.fallbackCount, 1);
  assert.equal(unsupported.spot?.id, "saved:all-in");
});

test("does not replay a saved decision if the drill would reward the mistake or disagree with River", () => {
  const strong = spots.find((spot) => spot.id === "sprint:rv-nut-flush")!;
  assert.equal(evaluateQuickDrillSpot(strong).best, "Raise");
  const advice = { action: "Call", amount: strong.table.toCall, reason: "" } as const;
  const [rewarded, disagrees] = [
    findSessionLeaks([hand("rewarded", { table: strong.table, actualAction: "Raise", advice })])[0],
    findSessionLeaks([hand("disagrees", { table: strong.table, actualAction: "Fold", advice })])[0],
  ];
  for (const leak of [rewarded, disagrees]) {
    assert.equal(leak.spot, undefined);
    assert.equal(leak.fallbackCount, 1);
    assert.equal(leak.mistakes, 1);
  }
});

test("retains modeled loss for a near-optimal mistake without offering it as an exact replay", () => {
  const base = spots.find((spot) => spot.id === "sprint:rv-bluff-catch")!;
  const table = { ...base.table, players: base.table.players.map((p) =>
    p.active ? { ...p, range: "KdQd:0.99,AdKh" } : p) };
  const evaluation = evaluateQuickDrillSpot({ ...base, table });
  const loss = -evDeltaBB(evaluation, "Raise");
  assert.equal(evaluation.best, "Call");
  assert.ok(loss > 0 && loss <= 0.1);
  const [leak] = findSessionLeaks([hand("near", {
    table, actualAction: "Raise", actualAmount: drillRaiseTo(table),
    advice: { action: "Call", amount: table.toCall, reason: "" },
  })]);
  assert.equal(leak.spot, undefined);
  assert.equal(leak.fallbackCount, 0);
  assert.equal(leak.estimatedBB, loss);
});

test("uses modeled EV only when a recorded raise or shove matches the drill size", () => {
  const price = drillRaiseTo(river.table);
  const raised = (actualAmount: number) => findSessionLeaks([
    hand("raised", { actualAction: "Raise", actualAmount }),
  ])[0];
  assert.equal(raised(price).fallbackCount, 0);
  assert.ok(raised(price).estimatedBB > 1);
  assert.equal(raised(price + 0.02).fallbackCount, 1);
  assert.equal(raised(price + 5).estimatedBB, 1);
  assert.ok(raised(price + 5).spot);

  const shoved = (stack: number) => findSessionLeaks([
    hand("shoved", { table: { ...river.table, stack }, actualAction: "All-in", actualAmount: stack }),
  ])[0];
  assert.equal(shoved(river.table.stack).fallbackCount, 1);
  assert.equal(shoved(price - 1).fallbackCount, 0);
});

test("uses the full stack to classify actual and advised all-in raises without amounts", () => {
  const [callSpot] = buildTargetedQuickDrillSprint({ street: 3, title: "Call", advised: "Call" }, 42);
  assert.equal(evaluateQuickDrillSpot(callSpot).best, "Call");
  const [actual] = findSessionLeaks([hand("actual-shove", {
    table: callSpot.table, actualAction: "All-in",
    advice: { action: "Call", amount: callSpot.table.toCall, reason: "" },
  })]);
  assert.equal(actual.spot?.id, "saved:actual-shove");
  assert.equal(actual.fallbackCount, 1);

  const strong = spots.find((spot) => spot.id === "sprint:rv-nut-flush")!;
  const [advised] = findSessionLeaks([hand("advised-shove", {
    table: strong.table, actualAction: "Fold",
    advice: { action: "All-in", reason: "" } as SavedHand["advice"],
  })]);
  assert.equal(advised.spot?.id, "saved:advised-shove");
  assert.equal(advised.fallbackCount, 0);
});

test("targeted sprint repeats the exact leak first and five distinct legal decision tables", () => {
  const table = { ...river.table, players: river.table.players.map((p) =>
    p.active ? { ...p, range: "AsAd:0.8, KK, QJs" } : p) };
  const [leak] = findSessionLeaks([hand("exact", { table })]);
  const sprint = buildTargetedQuickDrillSprint(leak, 42);
  assert.equal(sprint[0], leak.spot);
  assert.equal(sprint[0].table.pot, table.pot);
  assert.equal(sprint.length, 5);
  assert.equal(new Set(sprint.map((spot) => JSON.stringify(spot.table))).size, 5);
  assert.deepEqual(sprint, buildTargetedQuickDrillSprint(leak, 42));
  for (const spot of sprint) {
    assert.equal(spot.table.street, leak.street);
    assert.equal(spot.category, leak.title);
    assert.ok(isDrillDecision(spot.table));
    assert.ok(Number.isFinite(evaluateQuickDrillSpot(spot, 200).equity));
  }
});

test("unplayable spots still launch five unique, evaluable practice hands on the same street", () => {
  for (const street of [0, 1, 2, 3] as const) {
    for (const advised of ["Check", "Bet", "Fold", "Call", "Raise", "All-in"] as const) {
      const title = `Practice ${advised}`;
      const sprint = buildTargetedQuickDrillSprint({ title, street, advised }, 99);
      assert.equal(new Set(sprint.map((spot) => JSON.stringify(spot.table))).size, 5);
      for (const spot of sprint) {
        assert.equal(spot.table.street, street);
        assert.equal(spot.category, title);
        assert.ok(Number.isFinite(evaluateQuickDrillSpot(spot, 100).equity));
      }
    }
  }
});
