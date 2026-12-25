import { normalizedTable } from "./betting";
import { actionSummary, journalMoney, linkedHands, sessionDuration, sessionNet } from "./journal";
import { formatSignedBB, isSpotMastered } from "./leak-drills";
import type { LeakDrillProgressMap } from "./leak-drills";
import type { SessionLeak } from "./leak-finder";
import { assumeMissingRiverBettingRanges, publicSpotBase, readSpot, spotURL } from "./spots";
import { analyzeSpot, canAssumeRiverRanges } from "./spot-analysis";
import { money } from "./types";
import type { PokerSession, SavedHand } from "./types";

function rankHands(hands: SavedHand[]) {
  return hands.map((h) => ({ ...h, table: normalizedTable(h.table) }))
    .filter((h) => Number.isFinite(h.table.pot))
    .sort((a, b) => b.table.pot - a.table.pot || a.id.localeCompare(b.id));
}

export function summarizeRecap(session: PokerSession, hands: SavedHand[]) {
  const linked = linkedHands(session, hands), ranked = rankHands(linked);
  for (const hand of ranked) {
    try {
      const link = spotURL(hand.table);
      const shared = readSpot(new URL(link).search)?.table;
      if (!shared) continue;
      const table = normalizedTable(shared);
      try {
        if (!analyzeSpot(table).choices.some((choice) => choice.available)) continue;
      } catch (error) {
        if (!(error instanceof Error && canAssumeRiverRanges(table, error.message))) continue;
        if (!analyzeSpot(assumeMissingRiverBettingRanges(table)).choices.some((choice) => choice.available)) continue;
      }
      return recapDetails(session, linked, ranked[0], hand, link);
    } catch {
      // A saved snapshot may have no playable decision.
    }
  }
  return recapDetails(session, linked, ranked.at(0), ranked.at(0));
}

export function recapWithoutLink(session: PokerSession, hands: SavedHand[]) {
  const linked = linkedHands(session, hands);
  const biggest = rankHands(linked).at(0);
  return recapDetails(session, linked, biggest, biggest);
}

function recapDetails(session: PokerSession, linked: SavedHand[], biggest?: SavedHand, keyHand?: SavedHand, url?: string) {
  const { reviewed, matched } = actionSummary(linked);
  const net = sessionNet(session);
  return {
    title: session.name.trim() || "Cash game",
    stakes: `${session.stakes} · ${session.currency}`,
    date: new Date(`${session.date}T12:00:00`).toLocaleDateString(undefined, { dateStyle: "long" }),
    netLabel: journalMoney(session.currency, net, true),
    negative: net < 0,
    buyIn: journalMoney(session.currency, session.buyInCents),
    cashOut: journalMoney(session.currency, session.cashOutCents),
    duration: sessionDuration(session.durationMinutes) ?? "Not logged",
    adviceMatch: reviewed ? `${Math.round(matched / reviewed * 100)}%` : "Not reviewed",
    keyHand,
    pot: biggest ? money(biggest.table, biggest.table.pot) : undefined,
    url,
  };
}

export type SessionRecap = ReturnType<typeof summarizeRecap> & { topLeak?: string };
export const recapHome = publicSpotBase.replace(/\/$/, "");
export const recapShareURL = (recap: SessionRecap) => recap.url ?? recapHome;
export const recapLeakLabel = (recap: SessionRecap) => recap.topLeak ?? "No leak identified";
export function recapTopLeak(leak: SessionLeak, progress: LeakDrillProgressMap) {
  if (leak.spot && isSpotMastered(progress[leak.spot.id])) return `${leak.title} · Patched in drills`;
  return `${leak.title} · ${formatSignedBB(leak.estimatedBB)} estimated${leak.fallbackCount ? " (includes benchmark)" : ""}`;
}
export const recapStats = (recap: SessionRecap) => [
  ["Buy-in", recap.buyIn], ["Cash-out", recap.cashOut],
  ["Duration", recap.duration], ["River accuracy", recap.adviceMatch],
  ["Biggest pot", recap.pot ?? "Not recorded"],
];
