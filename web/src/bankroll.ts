import { actionSummary, sessionNet } from "./journal";
import { localDay, previousDay } from "./spots";
import { REVIEW_ACTIONS } from "./types";
import type { PokerSession, ReviewAction, SavedHand } from "./types";
import type { TrainerHistory } from "./spots";

const reviewTime = (hand: SavedHand) => Date.parse(hand.reviewedAt ?? hand.date);
const matchRate = ({ reviewed, matched }: ReturnType<typeof actionSummary>) =>
  reviewed ? matched / reviewed : undefined;

export function summarizeBankroll(sessions: PokerSession[], hands: SavedHand[], currency: string) {
  const ordered = sessions.filter((s) => s.currency === currency)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  let totalNet = 0, timedNet = 0, totalMinutes = 0, netInBB = 0, totalHandsPlayed = 0;
  let timedBBNet = 0, timedBBMinutes = 0;
  const points = ordered.map((session) => {
    const net = sessionNet(session);
    totalNet += net;
    if (session.durationMinutes && session.durationMinutes > 0) {
      timedNet += net;
      totalMinutes += session.durationMinutes;
      if (session.bigBlindCents && session.bigBlindCents > 0) {
        timedBBNet += net / session.bigBlindCents;
        timedBBMinutes += session.durationMinutes;
      }
    }
    if (session.handsPlayed && session.bigBlindCents) {
      netInBB += net / session.bigBlindCents;
      totalHandsPlayed += session.handsPlayed;
    }
    return { id: session.id, date: session.date, title: session.name.trim() || "Cash game",
      net, cumulative: totalNet };
  });

  const reviewed = hands.filter((h) => h.advice && h.actualAction)
    .sort((a, b) => reviewTime(a) - reviewTime(b) || a.id.localeCompare(b.id));
  const middle = Math.floor(reviewed.length / 2);
  const earlier = reviewed.slice(0, middle), recent = reviewed.slice(middle);
  const oldRate = matchRate(actionSummary(earlier)), newRate = matchRate(actionSummary(recent));
  let biggestLeakImproved: { action: ReviewAction; drop: number } | undefined;
  for (const action of REVIEW_ACTIONS) {
    const before = actionSummary(earlier.filter((h) => h.advice?.action === action));
    const after = actionSummary(recent.filter((h) => h.advice?.action === action));
    if (!before.reviewed || !after.reviewed) continue;
    const drop = before.different / before.reviewed - after.different / after.reviewed;
    if (drop > (biggestLeakImproved?.drop ?? 0)) biggestLeakImproved = { action, drop };
  }

  return {
    currency, points, totalNet,
    hourlyRate: totalMinutes ? timedNet * 60 / totalMinutes : undefined,
    bbPerHour: timedBBMinutes ? timedBBNet * 60 / timedBBMinutes : undefined,
    bbPerHundred: totalHandsPlayed ? netInBB * 100 / totalHandsPlayed : undefined,
    averageNet: points.length ? totalNet / points.length : undefined,
    adviceAlignment: matchRate(actionSummary(reviewed)),
    alignmentDelta: oldRate === undefined || newRate === undefined ? undefined : newRate - oldRate,
    biggestLeakImproved,
  };
}

export function bankrollPlot(points: ReturnType<typeof summarizeBankroll>["points"], width: number, height: number) {
  const { high, low } = points.reduce(({ high, low }, p) => ({
    high: Math.max(high, p.cumulative), low: Math.min(low, p.cumulative),
  }), { high: 0, low: 0 });
  const y = (value: number) => high === low ? height / 2 : 10 + (height - 20) * (high - value) / (high - low);
  const origin = { x: 21, y: y(0) };
  const coordinates = points.map((p, i) => ({
    x: origin.x + Math.max(0, width - origin.x - 8) * (i + 1) / points.length,
    y: y(p.cumulative),
  }));
  return { origin, coordinates };
}

function localeWeekStart() {
  const locale = new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale) as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number };
    weekInfo?: { firstDay: number };
  };
  return (locale.getWeekInfo?.().firstDay ?? locale.weekInfo?.firstDay ?? 7) % 7;
}

export function weeklyProgress(hands: SavedHand[], trainer: TrainerHistory, drillDays: Set<string>,
  now = new Date(), weekStart = localeWeekStart()) {
  const studyDays = new Set(drillDays);
  for (const [day, run] of Object.entries(trainer)) if (run.choices.length === 5) studyDays.add(day);
  let day = localDay(now), streak = 0;
  if (!studyDays.has(day)) day = previousDay(day);
  while (studyDays.has(day)) { streak++; day = previousDay(day); }

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (start.getDay() - weekStart + 7) % 7);
  const reviewed = hands.filter((h) => {
    const date = reviewTime(h);
    return h.actualAction && date >= +start && date <= +now;
  }).length;
  return { streak, reviewed };
}
