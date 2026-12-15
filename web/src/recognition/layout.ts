import type { Card } from "../types";

export interface Detection {
  card: Card | null;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
  needsConfirmation?: boolean;
}

export interface CardRead extends Detection {
  issue?: "identity" | "position" | "duplicate";
}

export interface PlayerCount {
  count: number;
  confidence: number;
  issue?: "incomplete-table" | "visible-people";
}

export interface ScanResult {
  holeCards: (CardRead | null)[];
  board: (CardRead | null)[];
  unassignedCards: CardRead[];
  playerCount: PlayerCount | null;
  warnings: string[];
}

const midpoint = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const bound = (a: number, lo: number, hi: number) => a >= lo && a <= hi;
const MAX_BOARD_SLOTS = 5;
const MAX_MISSING_SLOT_GAP = 2.32;

function* boardWindows(count: number) {
  for (let start = 0; start <= count - 3; start++) {
    for (let end = start + 3; end <= Math.min(count, start + MAX_BOARD_SLOTS); end++) {
      yield [start, end] as const;
    }
  }
}

function boardRows(cards: Detection[]) {
  const rows = new Map<string, { slots: (Detection | null)[]; count: number; score: number }>();
  for (const a of cards) for (const b of cards) {
    const slope = (b.y - a.y) / (b.x - a.x);
    if (b.x <= a.x || !bound(slope, -0.42, 0.42) || Math.abs(a.y - b.y) > 0.17) continue;
    if (!bound(a.y, 0.2, 0.75) || !bound(b.y, 0.2, 0.75)) continue;
    const aligned = cards.filter((c) =>
      Math.abs(c.y - a.y - slope * (c.x - a.x)) < 0.23 * a.height &&
      bound(c.width / a.width, 0.58, 1.7) &&
      bound(c.height / a.height, 0.59, 1.65),
    ).sort((l, r) => l.x - r.x);
    for (const [start, end] of boardWindows(aligned.length)) {
      const group = aligned.slice(start, end);
      const center = group.reduce((sum, c) => sum + c.x / group.length, 0);
      if (!bound(center, 0.26, 0.75)) continue;
      const gaps = group.slice(1).map((c, i) => c.x - group[i].x);
      const step = [...gaps].sort((l, r) => l - r)[Math.floor((gaps.length - 1) / 2)];
      const width = midpoint(group.map((c) => c.width));
      if (!bound(step / width, 0.55, 1.85)) continue;
      const slots: (Detection | null)[] = [group[0]];
      let spacingError = 0;
      for (let i = 0; i < gaps.length; i++) {
        const pitch = gaps[i] / step;
        const missing = bound(pitch, 1.65, MAX_MISSING_SLOT_GAP);
        if (missing) slots.push(null);
        else if (!bound(pitch, 0.55, 1.5)) {
          slots.length = 0;
          break;
        }
        spacingError += Math.abs(pitch - (missing ? 2 : 1));
        slots.push(group[i + 1]);
      }
      if (slots.length < 3 || slots.length > MAX_BOARD_SLOTS) continue;
      const separation = group.length === MAX_BOARD_SLOTS ? 1.35 : MAX_MISSING_SLOT_GAP;
      if ((start > 0 && group[0].x - aligned[start - 1].x <= separation * step) ||
          (end < aligned.length && aligned[end].x - group[group.length - 1].x <= separation * step)) continue;
      const height = midpoint(group.map((c) => c.height));
      const sizeError = group.reduce((sum, c) => sum + Math.abs(c.width / width - 1) + Math.abs(c.height / height - 1), 0);
      const score = group.reduce((sum, c) => sum + c.confidence / group.length, 0)
        - Math.abs(center - 0.5) - 0.8 * Math.abs(slope) - 0.18 * (slots.length - group.length)
        - spacingError / gaps.length - sizeError / group.length;
      const key = group.map((c) => cards.indexOf(c)).join(",");
      const previous = rows.get(key);
      if (!previous || score > previous.score) {
        rows.set(key, { slots, count: group.length, score });
      }
    }
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || b.score - a.score);
}

function heroPairs(cards: Detection[], board: (Detection | null)[]) {
  const visibleBoard = board.filter((c) => c !== null);
  const pairs: { cards: Detection[]; score: number }[] = [];
  for (const a of cards) for (const b of cards) {
    if (b.x <= a.x || (a.card && a.card === b.card) || visibleBoard.includes(a) || visibleBoard.includes(b)) continue;
    const x = (a.x + b.x) / 2;
    const y = (a.y + b.y) / 2;
    const width = (a.width + b.width) / 2;
    const height = (a.height + b.height) / 2;
    if (!bound(x, 0.28, 0.72) || y < 0.54 || y > 0.94) continue;
    if (!bound((b.x - a.x) / width, 0.42, 1.45) || Math.abs(b.y - a.y) > height * 0.47) continue;
    if (!bound(a.width / b.width, 0.30, 2.6) || !bound(a.height / b.height, 0.56, 1.8)) continue;
    if (visibleBoard.some((c) => c.y + c.height * 0.41 >= Math.min(a.y, b.y))) continue;
    const nearby = cards.some((c) => c !== a && c !== b && !visibleBoard.includes(c)
      && c.x > a.x - 1.2 * width && c.x < b.x + 1.2 * width
      && bound(c.height / height, 0.60, 1.6) && Math.abs(c.y - y) < 0.32 * height);
    if (nearby) continue;
    const score = a.confidence + b.confidence - 1.55 * Math.abs(x - 0.5) + 0.35 * y;
    pairs.push({ cards: [a, b], score });
  }
  return pairs.sort((a, b) => b.score - a.score);
}

export function assignCards(detections: Detection[], acceptance = 0.70): Omit<ScanResult, "playerCount"> {
  const reliable = (card: Detection) => card.confidence >= acceptance && !card.needsConfirmation;
  const cards = detections.filter((c) => c.confidence >= 0.27 && !c.needsConfirmation);
  const [first, next] = boardRows(cards);
  const row = first && !(next && first.count === next.count && first.score - next.score < 0.18) ? first : null;
  const board = row?.slots ?? [];
  const [pair, alternative] = heroPairs(cards, board);
  const holeCards = pair && !(alternative && pair.score - alternative.score < 0.2) ? pair.cards : [];
  const assigned = [...holeCards, ...board];
  const toRead = (card: Detection | null): CardRead | null => {
    if (!card) return null;
    if (!card.card) return { ...card, issue: "identity" };
    if (assigned.filter((other) => other?.card === card.card).length > 1)
      return { ...card, issue: "duplicate" };
    return reliable(card) ? card : { ...card, issue: "identity" };
  };
  const warnings = [];
  if (!holeCards.length || !board.length) warnings.push("Some card positions could not be determined.");
  if (assigned.some((card) => !card || toRead(card)?.issue)) warnings.push("Unclear card reads were left blank.");
  return {
    holeCards: holeCards.map(toRead),
    board: board.map(toRead),
    unassignedCards: detections.filter((card) => card.card && !assigned.includes(card))
      .map((card) => ({ ...card, issue: reliable(card) ? "position" : "identity" })),
    warnings,
  };
}
