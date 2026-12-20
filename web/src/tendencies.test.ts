import test from "node:test";
import assert from "node:assert/strict";
import { analyze, encode } from "./engine";
import { newSeats, nextHand, persistLive, readLive, startHand, toTable, validLive, withAssumedRanges } from "./live";
import { decision } from "./native-model";
import { readSpot, spotURL } from "./spots";
import { migrateHand, readTableDraft, validTable } from "./storage";
import { exampleTable, newPlayer, STYLES, TENDENCY_PRESETS } from "./types";
import type { Style, TableState } from "./types";

const board = ["As", "Kc", "8d", "4h", "2s"];
function river(style: Style, range: string | undefined = undefined, toCall = 0): TableState {
  return {
    ...exampleTable(),
    example: false, hero: ["Ah", "Qd"], board, street: 3, dealer: 0,
    aggressor: true, pot: toCall ? 90 : 100, toCall, committed: 0, minRaise: toCall ? 60 : 2, stack: 300,
    players: [{ ...newPlayer(1), style, range, stack: 300, committed: toCall,
      preflop: "called", action: toCall ? "bet" : "checked" }],
  };
}
const closeTo = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≠ ${expected}`);

for (const preset of TENDENCY_PRESETS) {
  test(`${preset} uses exact weighted equity, contestable pot odds, and a one-line read`, () => {
    // Hero beats J-high, splits with AQ, and loses to three kings.
    const result = analyze(river(preset, "JsTs:0.75,AcQs:0.5,KsKh:0.25", 30));
    assert.equal(result.breakdown.method, "exact");
    assert.equal(result.breakdown.combos, 3);
    closeTo(result.equity, 2 / 3);
    closeTo(result.win, 1 / 2);
    closeTo(result.tie, 1 / 3);
    closeTo(result.required, .25);
    closeTo(result.callEV, 50);
    assert.match(result.exploit ?? "", new RegExp(`^${preset}: [^\\n]+\\.$`));

    const capped = analyze({ ...river(preset, "JsTs:0.75,AcQs:0.5,KsKh:0.25", 30), stack: 10 });
    closeTo(capped.required, .125);
    assert.equal(capped.action, "All-in");
    assert.equal(capped.amount, 10);
    assert.equal(capped.exploit, undefined);
  });
}

test("unconfirmed river bets still need a range or opt-in; modeled presets give distinct equity", () => {
  const results = TENDENCY_PRESETS.map(preset => {
    const table = river(preset, undefined, 30);
    assert.throws(() => analyze(table), /River value\/bluff range needed/);
    const estimated = analyze(table, undefined, undefined, false, true, true);
    assert.equal(estimated.breakdown.method, "exact");
    assert.ok(estimated.equity > 0 && estimated.equity < 1);
    assert.equal(estimated.required, .25);
    return estimated.equity;
  });
  assert.equal(new Set(results).size, TENDENCY_PRESETS.length);
  assert.ok(results[0] < results[4], "a Nit has more value than a Maniac in this spot");
  assert.throws(() => analyze(river("Unknown", undefined, 30), undefined, undefined, false, true, true), /River value\/bluff range needed/);
});

test("live estimates preserve preset river ranges after a simple three-bet", () => {
  const afterThreeBet = (style: Style, range?: string) => {
    const t = river(style, range, 30);
    return { ...t, players: [{ ...t.players[0], preflop: "threeBet" as const }] };
  };
  const nit = withAssumedRanges(afterThreeBet("Nit"));
  const maniac = withAssumedRanges(afterThreeBet("Maniac"));
  assert.equal(nit.players[0].range, undefined);
  assert.equal(maniac.players[0].range, undefined);
  const estimate = (t: TableState) => analyze(t, undefined, undefined, false, true, true);
  assert.ok(estimate(nit).equity < estimate(maniac).equity);
  assert.equal(withAssumedRanges(afterThreeBet("Nit", "JsTs")).players[0].range, "JsTs");
  const legacy = withAssumedRanges(afterThreeBet("Unknown"));
  assert.ok(legacy.players[0].range?.includes("JTs:0.5"));
});

test("live estimates still use an explicit fallback where the engine needs a complex re-raise range", () => {
  const t = river("Nit", undefined, 30);
  const reraiser = { ...t.players[0], preflop: "threeBet" as const };
  const spots: TableState[] = [
    { ...t, players: [{ ...reraiser, preflop: "fourBet" }] },
    { ...t, players: [{ ...reraiser, preflop: "squeeze" }] },
    { ...t, players: [reraiser, { ...reraiser, id: "villain2" }] },
    { ...t, street: 0, board: Array(5).fill(null), toCall: 40, players: [reraiser] },
  ];
  for (const spot of spots) {
    assert.throws(() => analyze(spot), /Complex re-raise sequence/);
    assert.ok(withAssumedRanges(spot).players.every(p => p.range?.startsWith("TT+")));
  }
});

test("station, TAG and LAG thresholds and river sizes differ at the same known equity", () => {
  const at = (style: Style, equity: number) => analyze(river(style, `JsTs:${equity},KsKh:${1 - equity}`));
  assert.equal(at("Unknown", .56).action, "Check");
  assert.equal(at("Calling Station", .56).action, "Bet");
  assert.equal(at("TAG", .59).action, "Bet");
  assert.equal(at("LAG", .58).action, "Bet");
  const sizes = (["Nit", "Unknown", "TAG", "LAG", "Calling Station"] as const).map(style => at(style, .8).amount);
  assert.deepEqual(sizes, [51, 58, 58, 63, 76]);
});

test("Nit steals and bluffs after a check while stations and aggressive presets suppress thin bluffs", () => {
  const air = (style: Style) => analyze({ ...river(style, "AhQd"), hero: ["7c", "3d"] });
  assert.equal(air("Nit").action, "Bet");
  assert.equal(air("Nit").amount, 40);
  assert.match(air("Nit").reason, /29% folds/);
  for (const style of ["Calling Station", "TAG", "LAG", "Maniac"] as const) {
    assert.equal(air(style).action, "Check");
  }
  const preflop = (style: Style, hero: string[], toCall: number, action: "unknown" | "threeBet") => {
    const t = river(style);
    return decision({ ...t, street: 0, hero, board: Array(5).fill(null), pot: 30, toCall,
      minRaise: 0, players: [{ ...t.players[0], preflop: action }] }, .45, hero.map(encode), []);
  };
  assert.equal(preflop("Unknown", ["8s", "4d"], 1, "unknown").action, "Fold");
  assert.equal(preflop("Nit", ["8s", "4d"], 1, "unknown").action, "Raise");
  assert.equal(preflop("Unknown", ["As", "Qd"], 20, "threeBet").action, "Call");
  assert.equal(preflop("Nit", ["As", "Qd"], 20, "threeBet").action, "Fold");
});

test("TAG respects big raises, LAG keeps wider bets in, and Maniac avoids thin call-downs", () => {
  const facing = (style: Style, equity: number) => analyze(river(style, `JsTs:${equity},KsKh:${1 - equity}`, 30));
  assert.equal(facing("Unknown", .27).action, "Call");
  assert.equal(facing("TAG", .27).action, "Fold");
  assert.equal(facing("Maniac", .27).action, "Fold");
  assert.equal(facing("Unknown", .75).action, "Raise");
  assert.equal(facing("LAG", .75).action, "Call");
});

test("Maniac traps on earlier streets but raises a strong hand for river value", () => {
  const t = river("Maniac", "JsTs:0.8,KsKh:0.2", 30);
  const result = analyze(t);
  assert.equal(result.action, "Raise");
  assert.equal(result.amount, 126);
  assert.match(result.exploit ?? "", /river value/);
  for (const street of [1, 2]) {
    const flopOrTurn = river("Maniac", "JsTs:0.95,KsKh:0.05", 30);
    const trap = analyze({ ...flopOrTurn, street, board: board.map((card, i) => i < street + 2 ? card : null) }, undefined, undefined, true);
    assert.equal(trap.action, "Call");
    assert.equal(trap.amount, 30);
    assert.match(trap.exploit ?? "", /Trap/);
  }
});

test("notes and every existing style survive local storage, while public spots omit private notes", (t) => {
  const data = new Map<string, string>();
  const priorStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  } });
  t.after(() => {
    if (priorStorage) Object.defineProperty(globalThis, "localStorage", priorStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const config = { players: 2, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "USD" };
  for (const style of STYLES) {
    const seats = newSeats(config);
    seats[1] = { ...seats[1], style };
    const legacy = startHand(config, 0, ["As", "Kd"], seats);
    assert.ok(persistLive(legacy));
    assert.equal(readLive()?.seats[1].style, style);
    assert.equal(readLive()?.seats[1].note, undefined);
    assert.ok(validTable(toTable(legacy)));

    legacy.seats[1].note = "  Private seat read  ";
    assert.ok(persistLive(legacy));
    const restored = readLive();
    assert.ok(restored);
    const next = nextHand(restored);
    assert.equal(next.seats[1].note, "Private seat read");
    assert.equal(newSeats(config, next.seats)[1].note, "Private seat read");
    const table = toTable(restored);
    assert.equal(table.players[0].note, "Private seat read");
    data.set("river.web.table.v1", JSON.stringify(table));
    assert.equal(readTableDraft().table.players[0].note, "Private seat read");
    assert.equal(migrateHand({ id: "saved", date: "2026-01-01", table })?.table.players[0].note, "Private seat read");
    const url = new URL(spotURL(table));
    assert.equal(readSpot(url.search)?.table?.players[0].style, style);
    assert.equal(readSpot(url.search)?.table?.players[0].note, undefined);
    assert.ok(!decodeURIComponent(url.href).includes("Private"));
    legacy.seats[1].note = "   ";
    assert.ok(persistLive(legacy));
    assert.equal(readLive()?.seats[1].note, undefined);
    assert.equal(validLive({ ...legacy, seats: [legacy.seats[0], { ...legacy.seats[1], note: 42 }] }), false);
    assert.equal(validTable({ ...table, players: [{ ...table.players[0], note: 42 }] }), false);
  }
});
