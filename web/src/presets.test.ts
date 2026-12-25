import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { presetStacks, updateStartingStacks } from "./LiveTable";
import { addSeatBuyIn, net, newSeats, startHand, toTable, validLive } from "./live";
import { REGULARS_KEY, TABLE_PRESETS_KEY, loadPreset, readPresets, readRegulars, regularPatch, removePreset, removeRegular, savePreset, saveRegular } from "./presets";
import { SavedTables, SeatRegulars } from "./SavedTables";

const store = new Map<string, string>();
let full = false;
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error("quota");
      store.set(key, value);
    },
  },
});
beforeEach(() => {
  store.clear();
  full = false;
});

const config = { players: 6, smallBlind: 1, bigBlind: 2, buyIn: 200, currency: "USD" };
const stacks = [200, 150, 200, 320.5, 200, 80];

test("table presets persist, update by name and delete", () => {
  const [saved] = savePreset("  Friday $1/$2 6-Max ", config, stacks)!;
  assert.equal(saved.name, "Friday $1/$2 6-Max");
  assert.deepEqual(readPresets(), [{ id: saved.id, name: "Friday $1/$2 6-Max", config, stacks }]);
  const updated = savePreset("friday $1/$2 6-max", { ...config, buyIn: 300 }, stacks)!;
  assert.equal(updated.length, 1);
  assert.equal(updated[0].id, saved.id);
  assert.equal(readPresets()[0].config.buyIn, 300);
  assert.deepEqual(removePreset(saved.id), []);
  assert.deepEqual(readPresets(), []);
});

test("invalid presets and regulars are rejected and corrupt storage is ignored", () => {
  assert.equal(savePreset("  ", config, stacks), null);
  assert.equal(savePreset("Bad blinds", { ...config, smallBlind: 5 }, stacks), null);
  assert.equal(savePreset("Short", config, [200]), null);
  assert.equal(saveRegular(" ", "Nit"), null);
  assert.equal(store.size, 0);
  store.set(TABLE_PRESETS_KEY, "{oops");
  store.set(REGULARS_KEY, JSON.stringify([null, { id: "1", name: "Old", style: "Newbie" }, { id: "2", name: "Asha", style: "TAG" }]));
  assert.deepEqual(readPresets(), []);
  assert.deepEqual(readRegulars().map((r) => r.name), ["Asha"]);
});

test("a full or blocked store reports the failure", () => {
  full = true;
  assert.equal(savePreset("Friday", config, stacks), null);
  assert.equal(saveRegular("Asha", "LAG"), null);
});

test("regulars persist their tendency and trimmed note", () => {
  const [asha] = saveRegular(" Asha ", "Calling Station", "  calls every river  ")!;
  assert.deepEqual(readRegulars(), [{ id: asha.id, name: "Asha", style: "Calling Station", note: "calls every river" }]);
  saveRegular("ASHA", "Maniac", "");
  assert.deepEqual(readRegulars(), [{ id: asha.id, name: "ASHA", style: "Maniac" }]);
  saveRegular("Ravi", "Nit");
  assert.deepEqual(removeRegular(asha.id)!.map((r) => r.name), ["Ravi"]);
});

test("loading a preset resets chips and buy-ins but keeps the people seated", () => {
  const [preset] = savePreset("Friday", { ...config, currency: "INR" }, stacks)!;
  const previous = newSeats({ ...config, players: 3 });
  previous[1] = { ...previous[1], name: "Asha", style: "TAG", note: "tricky", stack: 999, buyIns: 3, buyInAmounts: [200, 200, 200] };
  const loaded = loadPreset(preset, previous);
  assert.deepEqual(loaded.config, preset.config);
  assert.deepEqual(loaded.seats.map((s) => s.stack), stacks);
  assert.ok(loaded.seats.every((s) => s.buyIns === 1 && s.buyInAmounts!.join() === "200"));
  assert.deepEqual([loaded.seats[1].id, loaded.seats[1].name, loaded.seats[1].style, loaded.seats[1].note], [previous[1].id, "Asha", "TAG", "tricky"]);
  const h = startHand(loaded.config, 3, [null, null], loaded.seats);
  assert.ok(validLive(h));
  assert.equal(net(h, 3), 120.5);
});

test("saved starting stacks include pre-deal rebuys but not mid-game winnings", () => {
  const seats = newSeats(config);
  seats[1] = addSeatBuyIn(seats[1], config.buyIn);
  assert.deepEqual(presetStacks(seats, 200, new Set(), false), [200, 400, 200, 200, 200, 200]);
  assert.deepEqual(presetStacks(updateStartingStacks(seats, 100, new Set()), 100, new Set(), false), [100, 300, 100, 100, 100, 100]);
  seats[2] = { ...seats[2], stack: 350 };
  seats[3] = { ...seats[3], stack: 75 };
  assert.deepEqual(presetStacks(seats, 200, new Set([seats[3].id]), true), [200, 200, 200, 75, 200, 200]);
});

test("assigning a regular replaces the player but not the chips", () => {
  const [regular] = saveRegular("Ravi", "Nit", "only bets the nuts")!;
  const h = startHand(config, 0);
  const before = { ...h.seats[2] };
  Object.assign(h.seats[2], regularPatch(regular));
  assert.deepEqual(h.seats[2], { ...before, name: "Ravi", style: "Nit", note: "only bets the nuts" });
  assert.ok(validLive(JSON.parse(JSON.stringify(h))));
  const player = toTable(h).players[1];
  assert.deepEqual([player.name, player.style, player.note], ["Ravi", "Nit", "only bets the nuts"]);
  const [, plain] = saveRegular("Meera", "LAG")!;
  Object.assign(h.seats[2], regularPatch(plain));
  assert.equal(h.seats[2].note, undefined);
});

test("saved tables and regulars render as one-tap choices", () => {
  savePreset("Friday", config, stacks);
  saveRegular("Ravi", "Nit");
  const tables = renderToStaticMarkup(createElement(SavedTables, { config, stacks, valid: true, onLoad: () => {} }));
  assert.match(tables, /Friday<\/strong><small>\$1\/\$2 · 6-max · buy-in \$200/);
  const seat = (style: "Nit" | "Newbie") => renderToStaticMarkup(createElement(SeatRegulars, { name: "Ravi", style, note: "", onAssign: () => {}, children: null }));
  assert.match(seat("Nit"), /Ravi<\/strong><small>Nit/);
  assert.match(seat("Nit"), /Update regular/);
  assert.match(seat("Newbie"), /disabled=""[^>]*>.*Update regular/);
});
