import { BOARD_COUNT, STREETS, cardName, formatAmount, position } from "./types";
import type { PokerSession, ReviewAction, SavedHand } from "./types";
import { handName } from "./evaluator";
import type { TablePreset } from "./presets";
import { visibleHandCards } from "./table-street";

export const QUICK_TAGS = ["3-Bet Pot", "Bluff", "Value", "Cooler", "Mistake"];
export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "CAD", "AUD", "CHIPS"];
export const POSITIONS = [
  "UTG",
  "UTG+1",
  "UTG+2",
  "UTG+3",
  "LJ",
  "HJ",
  "CO",
  "BTN",
  "BTN / SB",
  "SB",
  "BB",
];
export const tagKey = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function normalizeTags(tags: string[]) {
  const seen = new Set<string>();
  return tags.flatMap((raw) => {
    const text = [...raw.trim().replace(/\s+/g, " ")].slice(0, 32).join("");
    const key = tagKey(text);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [QUICK_TAGS.find((t) => tagKey(t) === key) || text];
  });
}
export function availableTags(hands: SavedHand[]) {
  return [
    ...QUICK_TAGS,
    ...normalizeTags(hands.flatMap((h) => h.tags))
      .filter((t) => !QUICK_TAGS.includes(t))
      .sort((a, b) => tagKey(a).localeCompare(tagKey(b))),
  ];
}
export function startingHandType(h: SavedHand) {
  const [a, b] = h.table.hero;
  return !a || !b
    ? "Incomplete"
    : a[0] === b[0]
      ? "Pocket pair"
      : a[1] === b[1]
        ? "Suited"
        : "Offsuit";
}
function cardCodes(term: string): string[] | undefined {
  return /^(?:(?:10|[akqjt2-9])[shdc])+$/.test(term)
    ? term.match(/(?:10|[akqjt2-9])[shdc]/g)!.map((c) => c.replace("10", "t"))
    : undefined;
}
function searchTerms(raw: string) {
  const ranks: Record<string, string> = {
    ace: "a",
    king: "k",
    queen: "q",
    jack: "j",
    ten: "t",
    "10": "t",
  };
  const suits: Record<string, string> = {
    spades: "s",
    hearts: "h",
    diamonds: "d",
    clubs: "c",
  };
  return tagKey(raw)
    .replace(/\uFE0F/g, "")
    .replace(
      /[♠♥♦♣]/g,
      (s) => ({ "♠": "s", "♥": "h", "♦": "d", "♣": "c" })[s]!,
    )
    .replace(
      /\b(ace|king|queen|jack|ten|10|[2-9])\s+of\s+(spades|hearts|diamonds|clubs)\b/g,
      (_, rank: string, suit: string) => (ranks[rank] || rank) + suits[suit],
    )
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((t) => cardCodes(t)?.join("") || t);
}
export interface HandFilter {
  query: string;
  tag: string;
  position: string;
  street: string;
}
export const emptyFilter = (): HandFilter => ({
  query: "",
  tag: "",
  position: "",
  street: "",
});
export function matchesHand(h: SavedHand, f: HandFilter) {
  if (f.tag && !h.tags.some((t) => tagKey(t) === tagKey(f.tag))) return false;
  if (f.position && position(h.table) !== f.position) return false;
  if (f.street && STREETS[h.table.street] !== f.street) return false;
  const cards = [
    ...h.table.hero,
    ...h.table.board.slice(0, BOARD_COUNT[h.table.street]),
  ].filter((c): c is string => !!c);
  const fields = [
    position(h.table),
    STREETS[h.table.street],
    startingHandType(h),
    h.note,
    handName(visibleHandCards(h.table)),
    ...h.tags,
  ];
  const metadataTerms = new Set(fields.flatMap(searchTerms));
  const visibleCodes = new Set(cards.map(tagKey));
  const text = tagKey([...fields, ...cards.map(cardName)].join(" "));
  return searchTerms(f.query).every((term) => {
    const codes = cardCodes(term);
    return codes
      ? codes.every((c) => visibleCodes.has(c)) || metadataTerms.has(term)
      : text.includes(term);
  });
}
export function actionSummary(hands: SavedHand[]) {
  const reviewed = hands.filter((h) => h.advice && h.actualAction);
  const matched = reviewed.filter(
    (h) => h.advice!.action === h.actualAction,
  ).length;
  return {
    total: hands.length,
    reviewed: reviewed.length,
    matched,
    different: reviewed.length - matched,
  };
}
export type Dimension = "Position" | "Street" | "Hand type";
export function breakdown(hands: SavedHand[], dimension: Dimension) {
  const title = (h: SavedHand) =>
    dimension === "Position"
      ? position(h.table)
      : dimension === "Street"
        ? STREETS[h.table.street]
        : startingHandType(h);
  const order =
    dimension === "Position"
      ? POSITIONS
      : dimension === "Street"
        ? STREETS
        : ["Pocket pair", "Suited", "Offsuit", "Incomplete"];
  return order.flatMap((label) => {
    const group = hands.filter((h) => title(h) === label);
    return group.length ? [{ title: label, ...actionSummary(group) }] : [];
  });
}
const FOCUS: Record<ReviewAction, [string, string]> = {
  Fold: [
    "Find the fold.",
    "You continued where River suggested folding. Review pot odds and opponent ranges before paying off.",
  ],
  Check: [
    "Leave room to check.",
    "Review whether betting builds value or only folds out weaker hands.",
  ],
  Call: [
    "Give the call another look.",
    "Compare your pot odds with the hands your opponent can have.",
  ],
  Bet: [
    "Look for missed value.",
    "Study which worse hands can call and which draws need to pay.",
  ],
  Raise: [
    "Revisit your raise spots.",
    "Review value targets, fold equity, and raise sizing.",
  ],
  "All-in": [
    "Review stack commitment.",
    "Check effective stacks and pot commitment.",
  ],
};
export function studyFocus(hands: SavedHand[]) {
  const summary = actionSummary(hands);
  const differences = hands.filter(
    (h) => h.advice && h.actualAction && h.advice.action !== h.actualAction,
  );
  if (!summary.reviewed)
    return {
      ...summary,
      title: "Turn a hand into a habit.",
      detail:
        "Link a hand and record your actual play to find your next study focus.",
    };
  if (!differences.length)
    return {
      ...summary,
      title: "Your actions are in sync.",
      detail:
        "Revisit sizing and opponent reads next; matching advice does not guarantee a win.",
    };
  // Stable ties follow the native review action order, with the later action winning.
  const action = (Object.keys(FOCUS) as ReviewAction[]).reduce(
    (best, action) =>
      differences.filter((h) => h.advice!.action === action).length >=
      differences.filter((h) => h.advice!.action === best).length
        ? action
        : best,
    "Fold",
  );
  return { ...summary, title: FOCUS[action][0], detail: FOCUS[action][1] };
}
export function parseMoney(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(trimmed)) return;
  const [whole, fraction = ""] = trimmed.replace(",", ".").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= 100_000_000_000
    ? cents
    : undefined;
}
export function sessionPresetDraft(
  draft: PokerSession,
  preset: TablePreset,
  fields: { editing: boolean; buy?: number; cash?: number; cashEdited: boolean; bigBlind: string },
) {
  const { currency, smallBlind, bigBlind, buyIn, players } = preset.config;
  const presetName = preset.name.trim().slice(0, 40);
  const linked = {
    ...draft,
    presetId: preset.id,
    presetName,
    name: !draft.name.trim() || (!fields.editing && draft.name === draft.presetName) ? presetName : draft.name,
  };
  const presetBigBlind = String(Math.round(bigBlind * 100) / 100);
  if (fields.editing) {
    return {
      draft: linked,
      bigBlind: !fields.bigBlind.trim() && draft.currency === currency ? presetBigBlind : undefined,
    };
  }
  const presetBuyIn = String(Math.round(buyIn * 100) / 100);
  return {
    draft: {
      ...linked,
      stakes: `${formatAmount(currency, smallBlind)}/${formatAmount(currency, bigBlind)} · ${players}-max`,
      currency,
      handIDs: draft.currency === currency ? draft.handIDs : [],
    },
    bigBlind: presetBigBlind,
    buyIn: presetBuyIn,
    cashOut: !fields.cashEdited && fields.buy !== undefined && fields.cash === fields.buy ? presetBuyIn : undefined,
  };
}
export const sessionTotalBuyIn = (s: PokerSession) => s.buyInCents + (s.rebuysCents ?? 0);
export const sessionNet = (s: PokerSession) => s.cashOutCents - sessionTotalBuyIn(s);
export const sessionBBPerHour = (s: PokerSession) =>
  s.durationMinutes && s.durationMinutes > 0 && s.bigBlindCents && s.bigBlindCents > 0
    ? (sessionNet(s) / s.bigBlindCents) * 60 / s.durationMinutes
    : undefined;
export const bbFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, signDisplay: "exceptZero" });
export function sessionDuration(minutes?: number) {
  if (!minutes) return undefined;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}
export const journalMoney = (currency: string, cents: number, signed = false) =>
  new Intl.NumberFormat("en-US", {
    ...(currency === "CHIPS" ? { maximumFractionDigits: 2 } : { style: "currency", currency }),
    signDisplay: signed ? "exceptZero" : "auto",
  }).format(cents / 100);
export function currencyTotals(sessions: PokerSession[]) {
  return CURRENCIES.flatMap((currency) => {
    const group = sessions.filter((s) => s.currency === currency);
    return group.length
      ? [
          {
            currency,
            count: group.length,
            net: group.reduce((sum, s) => sum + sessionNet(s), 0),
          },
        ]
      : [];
  });
}
export const linkedHands = (s: PokerSession, hands: SavedHand[]) =>
  hands.filter(
    (h) => s.handIDs.includes(h.id) && h.table.currency === s.currency,
  );
export const pruneSessionLinks = (
  sessions: PokerSession[],
  hands: SavedHand[],
) =>
  sessions.map((s) => ({
    ...s,
    handIDs: linkedHands(s, hands).map((h) => h.id),
  }));
export function actionTitle(
  action?: ReviewAction,
  amount?: number,
  currency = "USD",
) {
  if (!action) return "Not recorded";
  return (
    action +
    (action !== "Fold" && action !== "Check" && amount !== undefined
      ? `${action === "Raise" ? " to" : ""} ${journalMoney(currency, Math.round(amount * 100))}`
      : "")
  );
}
