import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BankrollTrend } from "./BankrollTrend";
import { SessionRecapContent, SessionRecapPreview } from "./SessionRecap";
import { bankrollPlot, summarizeBankroll, weeklyProgress } from "./bankroll";
import { sessionBBPerHour, sessionDuration, sessionNet, sessionPresetDraft, sessionTotalBuyIn } from "./journal";
import { readSpot } from "./spots";
import { recapWithoutLink, summarizeRecap } from "./session-recap";
import { migrateHand, validSession } from "./storage";
import { exampleTable } from "./types";
import type { PokerSession, SavedHand } from "./types";
import type { DailyRun } from "./spots";

const session = (id: string, cashOutCents: number, patch: Partial<PokerSession> = {}): PokerSession => ({
  id, date: "2026-05-12", name: id, currency: "USD", stakes: "$1/$2 NLH",
  buyInCents: 20000, cashOutCents, handIDs: [], ...patch,
});
const hand = (id: string, patch: Partial<SavedHand> = {}): SavedHand => ({
  id, date: "2026-05-03T18:00:00", table: exampleTable(), note: "private", tags: ["Private"],
  advice: { action: "Call", amount: 8, reason: "private advice" },
  actualAction: "Fold", ...patch,
});
const complete: DailyRun = { choices: ["Call", "Call", "Call", "Call", "Call"], correct: [true, true, true, true, true] };

test("bankroll orders sessions, stays in one currency and uses only timed results for hourly rate", () => {
  const summary = summarizeBankroll([
    session("b", 13000, { durationMinutes: 60 }), session("a", 25000, { durationMinutes: 30 }),
    session("other currency", 100000, { currency: "EUR" }),
    session("night two", 29000, { date: "2026-05-13" }),
  ], [], "USD");
  assert.deepEqual(summary.points.map((p) => [p.title, p.net, p.cumulative]), [
    ["a", 5000, 5000], ["b", -7000, -2000], ["night two", 9000, 7000],
  ]);
  assert.equal(summary.hourlyRate, -2000 * 60 / 90);
  assert.equal(summary.averageNet, 7000 / 3);
  const { origin, coordinates } = bankrollPlot(summary.points, 329, 150);
  assert.deepEqual(coordinates.map((p) => p.x), [121, 221, 321]);
  assert.ok(coordinates[0].y < origin.y && coordinates[1].y > origin.y && coordinates[2].y === 10);
  const flat = summarizeBankroll([session("even", 20000)], [], "USD");
  assert.equal(flat.hourlyRate, undefined);
  assert.equal(bankrollPlot(flat.points, 320, 150).coordinates[0].y, 75);
});

test("session results subtract rebuys, and BB/hr needs a positive duration and big blind", () => {
  const legacy = session("legacy", 32500);
  const logged = { ...legacy, rebuysCents: 10000, durationMinutes: 60, bigBlindCents: 200 };
  assert.equal(sessionTotalBuyIn(legacy), 20000);
  assert.equal(sessionNet(legacy), 12500);
  assert.equal(sessionTotalBuyIn(logged), 30000);
  assert.equal(sessionNet(logged), 2500);
  assert.equal(sessionBBPerHour(logged), 12.5);
  assert.equal(sessionBBPerHour({ ...logged, cashOutCents: 30000 }), 0);
  assert.equal(sessionBBPerHour(legacy), undefined);
  assert.equal(sessionBBPerHour({ ...logged, durationMinutes: 0 }), undefined);
  assert.equal(sessionBBPerHour({ ...logged, bigBlindCents: -1 }), undefined);
});

test("BB/hr sums net big blinds and weights by eligible minutes in the selected currency", () => {
  const summary = summarizeBankroll([
    session("a", 27000, { durationMinutes: 30, bigBlindCents: 200, rebuysCents: 1000 }),
    session("b", 19000, { durationMinutes: 90, bigBlindCents: 100 }),
    session("no blind", 30000, { durationMinutes: 180 }),
    session("no duration", 30000, { bigBlindCents: 200 }),
    session("other currency", 100000, { currency: "EUR", durationMinutes: 60, bigBlindCents: 200 }),
  ], [], "USD");
  assert.equal(summary.bbPerHour, 10);
  assert.equal(summary.points[0].net, 6000);
  assert.equal(summary.totalNet, 25000);
  assert.equal(summarizeBankroll([], [], "USD").bbPerHour, undefined);
});

test("linking a preset to an existing session does not change BB/hr or invent it when no blind was recorded", () => {
  const preset = {
    id: "home", name: "Home game",
    config: { currency: "USD", smallBlind: 2, bigBlind: 5, buyIn: 500, players: 6 },
    stacks: Array(6).fill(500),
  };
  for (const [bigBlindCents, expected] of [[undefined, undefined], [200, 12.5]] as const) {
    const historical = session("historical", 22500, { durationMinutes: 60, bigBlindCents });
    const linked = sessionPresetDraft(historical, preset, { editing: true, cashEdited: false });
    assert.equal(linked.bigBlind, undefined);
    assert.equal(summarizeBankroll([linked.draft], [], "USD").bbPerHour, expected);
  }
});

test("advice trend uses comparable hands, review time, and the largest drop by recommended action", () => {
  const summary = summarizeBankroll([], [
    hand("c", { reviewedAt: "2026-05-14T10:00:00", actualAction: "Call" }),
    hand("b", { advice: { action: "Raise", amount: 20, reason: "" } }),
    hand("a"),
    hand("d", { reviewedAt: "2026-05-14T11:00:00", advice: { action: "Raise", amount: 20, reason: "" } }),
    hand("untagged", { actualAction: undefined }),
    hand("no advice", { advice: undefined }),
  ], "USD");
  assert.equal(summary.adviceAlignment, 0.25);
  assert.equal(summary.alignmentDelta, 0.5);
  assert.deepEqual(summary.biggestLeakImproved, { action: "Call", drop: 1 });
  assert.equal(summarizeBankroll([], [hand("one")], "USD").alignmentDelta, undefined);
});

test("weekly progress combines distinct study days and counts reviews from the local week only", () => {
  const hands = [
    hand("new review", { reviewedAt: "2026-05-13T17:00:00" }),
    hand("legacy review", { date: "2026-05-12T17:00:00", advice: undefined }),
    hand("prior week", { date: "2026-05-10T23:59:59" }),
    hand("future", { reviewedAt: "2026-05-14T23:00:00" }),
    hand("no action", { reviewedAt: "2026-05-13T13:00:00", actualAction: undefined }),
  ];
  const trainer = {
    "2026-05-11": complete, "2026-05-12": complete,
    "2026-05-14": { choices: ["Call"], correct: [true] } satisfies DailyRun,
  };
  assert.deepEqual(weeklyProgress(hands, trainer, new Set(["2026-05-12", "2026-05-13"]), new Date(2026, 4, 14, 18), 1),
    { streak: 3, reviewed: 2 });
});

test("optional duration and review timestamps preserve legacy session and hand records", () => {
  assert.ok(validSession(session("old", 20000)));
  assert.ok(validSession(session("timed", 20000, { durationMinutes: 95 })));
  assert.equal(validSession(session("bad", 20000, { durationMinutes: 0 })), false);
  assert.equal(validSession(session("bad", 20000, { durationMinutes: 2.5 })), false);
  assert.equal(sessionDuration(95), "1h 35m");
  const date = "2026-05-13T17:00:00Z";
  assert.equal(migrateHand(hand("reviewed", { reviewedAt: date }))?.reviewedAt, date);
  assert.equal(migrateHand(hand("legacy", { reviewedAt: "invalid" }))?.reviewedAt, undefined);
});

test("optional rebuys and preset data validate independently of legacy sessions", () => {
  const legacy = session("legacy", 20000);
  assert.ok(validSession(legacy));
  assert.ok(validSession({ ...legacy, rebuysCents: 0 }));
  assert.ok(validSession({ ...legacy, presetId: "friday" }));
  assert.ok(validSession({ ...legacy, rebuysCents: 100_000_000_000, presetId: "friday", presetName: "x".repeat(40) }));
  for (const patch of [
    { rebuysCents: -1 }, { rebuysCents: 1.5 }, { rebuysCents: 100_000_000_001 }, { rebuysCents: "100" },
    { presetId: "" }, { presetId: " " }, { presetId: 1 },
    { presetName: "x".repeat(41) }, { presetName: null },
  ]) assert.equal(validSession({ ...legacy, ...patch }), false);
});

test("recap links the largest playable same-currency hand and excludes journal data from the URL", () => {
  const largest = hand("all-in", { table: { ...exampleTable(), pot: 400, stack: 0 } });
  const playable = hand("a", { table: { ...exampleTable(), pot: 180 }, actualAction: "Call" });
  const other = hand("z", { table: { ...exampleTable(), pot: 180 } });
  const foreign = hand("eur", { table: { ...exampleTable(), pot: 500, currency: "EUR" } });
  const data = [other, largest, playable, foreign];
  const recap = summarizeRecap(session("Friday", 17500, { durationMinutes: 80, handIDs: data.map((h) => h.id) }),
    data);
  assert.equal(recap.keyHand?.id, "a");
  assert.equal(recap.adviceMatch, "33%");
  assert.equal(recap.pot, "$400");
  assert.equal(recap.duration, "1h 20m");
  const link = new URL(recap.url!);
  assert.equal(link.origin + link.pathname, "https://river.mynk322.in/");
  assert.equal(link.searchParams.get("spot"), "1");
  assert.equal(readSpot(link.search)?.table?.pot, 180);
  assert.doesNotMatch(link.href, /private|Friday/);
  const noLink = summarizeRecap(session("No decision", 20000, { handIDs: [largest.id] }), data);
  assert.equal(noLink.keyHand?.id, largest.id);
  assert.equal(noLink.url, undefined);
});

test("recap skips analyzable-looking shared links that cannot be played", () => {
  const table = exampleTable();
  const fourBet = hand("four-bet", {
    table: { ...table, pot: 500, players: [{ ...table.players[0], preflop: "fourBet" }] },
  });
  const playable = hand("playable", { table: { ...table, pot: 180 } });
  const data = [fourBet, playable];
  const recap = summarizeRecap(session("Cash", 20000, { handIDs: data.map((h) => h.id) }), data);
  assert.equal(recap.keyHand?.id, playable.id);
  assert.equal(new URL(recap.url!).searchParams.get("pot"), "180");
  const noLink = summarizeRecap(session("Cash", 20000, { handIDs: [fourBet.id] }), data);
  assert.equal(noLink.url, undefined);
});

test("recap preview and export details are available without any key-hand analysis", () => {
  const saved = hand("unverified", { actualAction: "Call" });
  const withHand = session("Offline cash", 23000, { durationMinutes: 90, handIDs: [saved.id] });
  const fallback = recapWithoutLink(withHand, [saved]);
  assert.equal(fallback.keyHand?.id, saved.id);
  assert.equal(fallback.url, undefined);
  assert.equal(fallback.netLabel, "+$30.00");
  assert.equal(fallback.duration, "1h 30m");
  assert.equal(fallback.adviceMatch, "100%");
  const preview = renderToStaticMarkup(createElement(SessionRecapPreview, { recap: fallback }));
  assert.match(preview, /Offline cash/);
  assert.match(preview, /Biggest pot/);
  assert.doesNotMatch(preview, /Key hand · Pot/);
  assert.equal(recapWithoutLink({ ...withHand, handIDs: [] }, [saved]).keyHand, undefined);
});

test("recap shows a disabled copy action only while waiting for key-hand validation", () => {
  const saved = hand("pending");
  const recap = recapWithoutLink(session("Checking", 22000, { handIDs: [saved.id] }), [saved]);
  const pending = renderToStaticMarkup(createElement(SessionRecapContent, { recap, checkingLink: true }));
  assert.match(pending, /<button[^>]*disabled=""[^>]*>.*Copy key-hand link/);
  assert.match(pending, /role="status">Checking for a playable key hand…/);
  const failed = renderToStaticMarkup(createElement(SessionRecapContent, { recap, checkingLink: false }));
  assert.doesNotMatch(failed, /Copy key-hand link|Checking for a playable key hand/);
  assert.match(failed, /No key-hand link available/);
  assert.match(failed, /Copy River link/);
  assert.match(failed, /value="https:\/\/river\.mynk322\.in"/);
});

test("bankroll and recap components render the key labels, chart and signed amounts", () => {
  const s = session("Friday", 17500, { durationMinutes: 30 });
  const trend = renderToStaticMarkup(createElement(BankrollTrend, {
    hands: [], sessions: [s], currency: "USD", drillDays: new Set<string>(), leakProgress: {},
  }));
  assert.match(trend, /Weekly progress/);
  assert.match(trend, /role="slider"/);
  assert.match(trend, /-\$50\.00\/hr/);
  assert.match(trend, /Biggest leak improved/);
  assert.match(trend, /Log duration and big blind/);
  const preview = renderToStaticMarkup(createElement(SessionRecapPreview, { recap: summarizeRecap(s, []) }));
  assert.match(preview, /\$1\/\$2 NLH/);
  assert.match(preview, /class="negative">-\$25\.00/);
  assert.match(preview, /30m/);
  assert.match(preview, /Not reviewed/);
  assert.match(preview, /River accuracy/);
  assert.match(preview, /Top leak patched/);
  assert.match(preview, /https:\/\/river\.mynk322\.in/);
  assert.doesNotMatch(preview, /Rebuys|BB\/hr|Table preset/);
});

test("bankroll trend and recap show BB/hr, rebuys and the saved table name", () => {
  const s = session("Friday", 32500, {
    durationMinutes: 60, bigBlindCents: 200, rebuysCents: 10000,
    presetId: "friday", presetName: "Friday home game",
  });
  const trend = renderToStaticMarkup(createElement(BankrollTrend, {
    hands: [], sessions: [s], currency: "USD", drillDays: new Set<string>(), leakProgress: {},
  }));
  assert.match(trend, /BB\/hr<\/dt><dd>\+12\.5 BB\/hr/);
  assert.match(trend, /Timed sessions with big blind/);
  const preview = renderToStaticMarkup(createElement(SessionRecapPreview, { recap: recapWithoutLink(s, []) }));
  assert.match(preview, /Rebuys<\/dt><dd>\$100\.00/);
  assert.match(preview, /\+12\.5 BB\/hr/);
  assert.match(preview, /Table preset<\/dt><dd>Friday home game/);
  assert.match(preview, /href="https:\/\/river\.mynk322\.in"/);
});

test("bankroll shows advice alignment and leak improvement before any sessions are logged", () => {
  const hands = [hand("earlier"), hand("later", { actualAction: "Call", reviewedAt: "2026-05-14T10:00:00" })];
  const trend = renderToStaticMarkup(createElement(BankrollTrend, {
    hands, sessions: [], currency: "USD", drillDays: new Set<string>(), leakProgress: {},
  }));
  assert.match(trend, /Log a session to start your bankroll curve/);
  assert.match(trend, /Advice alignment<\/dt><dd>50%/);
  assert.match(trend, /Biggest leak improved<\/dt><dd>Call/);
  assert.doesNotMatch(trend, /role="slider"|Sessions logged/);
});

test("BB/100 weights sessions by total hands played, and hourly win rate takes precedence", () => {
  const s = session("six max", 26000, { handsPlayed: 100, bigBlindCents: 200 });
  const sessions = [
    s,
    session("heads up", 18000, { handsPlayed: 300, bigBlindCents: 100 }),
    session("incomplete", 40000, { handsPlayed: 100 }),
    session("different currency", 28000, { currency: "EUR", handsPlayed: 80, bigBlindCents: 400 }),
  ];
  const summary = summarizeBankroll(sessions, [], "USD");
  assert.equal(summary.bbPerHundred, 2.5);
  assert.equal(summary.hourlyRate, undefined);
  assert.equal(summarizeBankroll([sessions[2]], [], "USD").bbPerHundred, undefined);
  assert.ok(validSession(s));
  assert.equal(validSession({ ...s, handsPlayed: 0 }), false);
  assert.equal(validSession({ ...s, bigBlindCents: 1.5 }), false);
  const render = (sessions: PokerSession[]) => renderToStaticMarkup(createElement(BankrollTrend, {
    hands: [], sessions, currency: "USD", drillDays: new Set<string>(), leakProgress: {},
  }));
  assert.match(render(sessions), /Win rate<\/dt><dd>\+2\.5 BB\/100/);
  const timed = render([{ ...s, durationMinutes: 60 }, ...sessions.slice(1)]);
  assert.match(timed, /Win rate<\/dt><dd>\+\$60\.00\/hr/);
  assert.doesNotMatch(timed, /BB\/100/);
  assert.match(render([sessions[2]]), /Avg\. session P&amp;L/);
});
