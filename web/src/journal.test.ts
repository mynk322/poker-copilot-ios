import test from "node:test";
import assert from "node:assert/strict";
import { exampleTable, position } from "./types";
import type { PokerSession, SavedHand } from "./types";
import {
  actionSummary,
  actionTitle,
  availableTags,
  breakdown,
  currencyTotals,
  emptyFilter,
  journalMoney,
  linkedHands,
  matchesHand,
  normalizeTags,
  parseMoney,
  pruneSessionLinks,
  sessionNet,
  sessionPresetDraft,
  studyFocus,
} from "./journal";
import type { TablePreset } from "./presets";
import {
  migrateHand,
  persist,
  readHands,
  readSessions,
  validSession,
} from "./storage";

const hand = (extra: Partial<SavedHand> = {}): SavedHand => ({
  id: "h1",
  date: "2026-12-15T12:00:00Z",
  table: exampleTable(),
  note: "",
  tags: [],
  ...extra,
});
const session = (extra: Partial<PokerSession> = {}): PokerSession => ({
  id: "s1",
  date: "2026-12-15",
  name: "Evening",
  stakes: "1 / 2 NLH",
  currency: "USD",
  buyInCents: 20010,
  cashOutCents: 25030,
  handIDs: ["h1"],
  ...extra,
});

const preset: TablePreset = {
  id: "friday",
  name: "Friday home game",
  config: { currency: "USD", smallBlind: 2, bigBlind: 5, buyIn: 500, players: 6 },
  stacks: [500, 500, 500, 500, 500, 500],
};
const presetFields = { editing: false, buy: 20000, cash: 20000, cashEdited: false, bigBlind: "" };

test("linking a preset preserves existing session amounts, stakes, currency and hands", () => {
  const historical = session({ name: "Prior table", presetName: "Prior table", bigBlindCents: 200, rebuysCents: 5000 });
  const updated = sessionPresetDraft(historical, preset, { ...presetFields, editing: true, bigBlind: "2" });
  assert.deepEqual(updated.draft, { ...historical, presetId: "friday", presetName: preset.name });
  assert.equal(updated.buyIn, undefined);
  assert.equal(updated.cashOut, undefined);
  assert.equal(updated.bigBlind, undefined);
});

test("linking fills blank optional fields but never imports a blind in another currency", () => {
  const historical = session({ name: "" });
  const fields = { ...presetFields, editing: true };
  const same = sessionPresetDraft(historical, preset, fields);
  assert.equal(same.draft.name, preset.name);
  assert.equal(same.bigBlind, "5");
  const other = sessionPresetDraft({ ...historical, currency: "EUR" }, preset, fields);
  assert.equal(other.draft.currency, "EUR");
  assert.deepEqual(other.draft.handIDs, historical.handIDs);
  assert.equal(other.bigBlind, undefined);
});

test("new preset sessions update matching default cash-out, but not entered or invalid amounts", () => {
  const draft = session({ currency: "EUR", name: "" });
  const starting = sessionPresetDraft(draft, preset, presetFields);
  assert.equal(starting.buyIn, "500");
  assert.equal(starting.cashOut, "500");
  assert.equal(starting.bigBlind, "5");
  assert.equal(starting.draft.stakes, "$2/$5 · 6-max");
  assert.equal(starting.draft.currency, "USD");
  assert.deepEqual(starting.draft.handIDs, []);
  for (const patch of [{ cash: 0 }, { cashEdited: true }, { buy: undefined, cash: undefined }]) {
    assert.equal(sessionPresetDraft(draft, preset, { ...presetFields, ...patch }).cashOut, undefined);
  }
});
function storage() {
  const data = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v);
      },
    },
  });
  return data;
}
test("tag normalization canonicalizes quick tags, whitespace, accents and 32 Unicode characters", () => {
  assert.deepEqual(
    normalizeTags([
      " bluff ",
      "BLUFF",
      "  Thin   válue ",
      "thin value",
      "",
      "🂡".repeat(40),
    ]),
    ["Bluff", "Thin válue", "🂡".repeat(32)],
  );
  assert.deepEqual(availableTags([hand({ tags: ["bluff", "Zoo", "Alpha"] })]), [
    "3-Bet Pot",
    "Bluff",
    "Value",
    "Cooler",
    "Mistake",
    "Alpha",
    "Zoo",
  ]);
});
test("search combines every term and tag/position/street filters, not future cards", () => {
  const h = hand({ tags: ["3-Bet Pot", "Bluff"], note: "Review sizing" });
  h.table.board[3] = "Td";
  const f = {
    query: "As Qs sizing",
    tag: "bluff",
    position: position(h.table),
    street: "Flop",
  };
  assert.equal(matchesHand(h, f), true);
  for (const query of ["A♠ Q♠", "Ace of spades", "AsQs", "Qh,8c", "suited"])
    assert.equal(matchesHand(h, { ...emptyFilter(), query }), true, query);
  for (const query of ["Td", "Ten of diamonds", "10d", "Ts", "Ah Qs"])
    assert.equal(matchesHand(h, { ...emptyFilter(), query }), false, query);
  assert.equal(matchesHand(h, { ...f, position: "SB" }), false);
  assert.equal(matchesHand(h, { ...f, street: "Turn" }), false);
  assert.equal(matchesHand(h, { ...f, tag: "Value" }), false);
  const ten = hand();
  ten.table.hero = ["Ts", "Qs"];
  assert.equal(matchesHand(ten, { ...emptyFilter(), query: "10s" }), true);
  const cash = hand({ tags: ["Cash", "hearts"] });
  cash.table.hero = ["Ah", "Qd"];
  assert.equal(matchesHand(cash, { ...emptyFilter(), query: "As" }), false);
  assert.equal(matchesHand(cash, { ...emptyFilter(), query: "Ts" }), false);
  assert.equal(
    matchesHand(cash, { ...emptyFilter(), query: "Ace of spades" }),
    false,
  );
});
test("legacy migration preserves identifiers, dates, table, notes and saved reviews independently", () => {
  const old = hand();
  assert.deepEqual(
    migrateHand({ id: old.id, date: old.date, table: old.table }),
    {
      ...old,
      advice: undefined,
      actualAction: undefined,
      actualAmount: undefined,
    },
  );
  const reviewed = hand({
    note: "Keep me",
    tags: ["bluff", "BLUFF"],
    advice: { action: "Raise", amount: 25, reason: "Value" },
    actualAction: "Call",
    actualAmount: 8,
  });
  assert.deepEqual(migrateHand(reviewed), { ...reviewed, tags: ["Bluff"] });
  assert.equal(migrateHand({ ...old, table: { ...old.table, pot: -1 } }), null);
  assert.deepEqual(
    migrateHand({
      ...old,
      tags: [null, {}, "Value"],
      advice: { action: "bad" },
      actualAction: "bad",
      actualAmount: NaN,
    })?.tags,
    ["Value"],
  );
});
test("journal money uses exact minor units and rejects partial parses and invalid sessions", () => {
  assert.equal(parseMoney("0.10"), 10);
  assert.equal(parseMoney(" 250,30 "), 25030);
  assert.equal(sessionNet(session()), 5020);
  for (const value of [
    "1e3",
    "-2",
    "1.234",
    "2xyz",
    "",
    ".25",
    "1,000.00",
    "Infinity",
    "1000000000.01",
  ])
    assert.equal(parseMoney(value), undefined, value);
  assert.equal(validSession(session()), true);
  for (const changes of [
    { buyInCents: 0 },
    { cashOutCents: -1 },
    { buyInCents: 1.5 },
    { currency: "BAD" },
    { date: "2026-02-30" },
    { handIDs: [3] },
    { stakes: " " },
  ])
    assert.equal(validSession({ ...session(), ...changes }), false);
  assert.deepEqual(
    currencyTotals([
      session({ buyInCents: 10, cashOutCents: 30 }),
      session({ id: "s2", buyInCents: 20, cashOutCents: 0 }),
      session({ currency: "EUR" }),
    ]),
    [
      { currency: "USD", count: 2, net: 0 },
      { currency: "EUR", count: 1, net: 5020 },
    ],
  );
});
test("chip hands and session balances format and validate without an ISO currency", () => {
  const chips = session({ currency: "CHIPS", buyInCents: 10000, cashOutCents: 11250 });
  assert.equal(actionTitle("Raise", 12.5, "CHIPS"), "Raise to 12.5");
  assert.equal(journalMoney("CHIPS", sessionNet(chips), true), "+12.5");
  assert.equal(validSession(chips), true);
  assert.deepEqual(currencyTotals([chips]), [{ currency: "CHIPS", count: 1, net: 1250 }]);
});
test("action rates exclude missing reviews, compare actions not sizing, and group deterministically", () => {
  const a = hand({
    advice: { action: "Raise", amount: 25, reason: "" },
    actualAction: "Raise",
    actualAmount: 40,
  });
  const b = hand({
    id: "h2",
    advice: { action: "Fold", amount: 0, reason: "" },
    actualAction: "Call",
  });
  const missing = hand({ id: "h3", actualAction: "Call" });
  assert.deepEqual(actionSummary([a, b, missing]), {
    total: 3,
    reviewed: 2,
    matched: 1,
    different: 1,
  });
  assert.equal(breakdown([a, b, missing], "Hand type")[0].title, "Suited");
  assert.equal(breakdown([missing], "Position")[0].reviewed, 0);
  assert.equal(studyFocus([a, b, missing]).title, "Find the fold.");
  assert.equal(studyFocus([a]).different, 0);
  assert.equal(studyFocus([missing]).reviewed, 0);
});
test("links only use present same-currency hands; hand removal never removes sessions", () => {
  const usd = hand();
  const eur = hand({ id: "e", table: { ...exampleTable(), currency: "EUR" } });
  const s = session({ handIDs: ["h1", "e", "deleted"] });
  assert.deepEqual(linkedHands(s, [usd, eur]), [usd]);
  assert.deepEqual(pruneSessionLinks([s], [eur]), [{ ...s, handIDs: [] }]);
});
test("local stores round-trip review data and sessions, migrate old hands without rewriting, and surface failure", () => {
  const data = storage();
  const h = hand({
    advice: { action: "Bet", amount: 12, reason: "Value" },
    actualAction: "Check",
    tags: ["Value"],
  });
  assert.equal(persist("hands", [h]), true);
  assert.deepEqual(readHands()[0], { ...h, actualAmount: undefined });
  assert.equal(persist("sessions", [session()]), true);
  assert.deepEqual(readSessions(), [session()]);
  const original = JSON.stringify([{ id: h.id, date: h.date, table: h.table }]);
  data.set("river.web.hands.v1", original);
  assert.deepEqual(readHands()[0].tags, []);
  assert.equal(data.get("river.web.hands.v1"), original);
  data.set("river.web.hands.v1", "{");
  assert.deepEqual(readHands([h]), [h]);
  data.set("river.web.sessions.v1", JSON.stringify([{}, session()]));
  assert.deepEqual(readSessions(), [session()]);
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new Error("Denied");
    },
  });
  assert.equal(persist("hands", [h]), false);
  assert.deepEqual(readHands([h]), [h]);
  assert.deepEqual(readSessions([session()]), [session()]);
});
