import { cardName } from "./types";
import type { Card } from "./types";

export interface HandRanking {
  rank: number;
  name: string;
  tag: string;
  summary: string;
  cards: [Card, Card, Card, Card, Card];
  activeCount: number;
  groupSplit?: number;
}

export const HAND_RANKINGS: HandRanking[] = [
  {
    rank: 1,
    name: "Royal flush",
    tag: "Unbeatable",
    summary:
      "A–K–Q–J–10 of the same suit. The strongest hand in poker; ties split the pot.",
    cards: ["As", "Ks", "Qs", "Js", "Ts"],
    activeCount: 5,
  },
  {
    rank: 2,
    name: "Straight flush",
    tag: "Sequence · same suit",
    summary:
      "Five cards in order, all in one suit. Higher top card wins ties.",
    cards: ["9h", "8h", "7h", "6h", "5h"],
    activeCount: 5,
  },
  {
    rank: 3,
    name: "Four of a kind",
    tag: "4 of a kind",
    summary:
      "Four cards of matching rank plus one kicker. Higher quads win, then kicker.",
    cards: ["Qs", "Qh", "Qd", "Qc", "9s"],
    activeCount: 4,
  },
  {
    rank: 4,
    name: "Full house",
    tag: "Trips + pair",
    summary:
      "Three of a kind paired with a separate pair. Higher trips win, then higher pair.",
    cards: ["Ks", "Kh", "Kd", "7c", "7d"],
    activeCount: 5,
    groupSplit: 3,
  },
  {
    rank: 5,
    name: "Flush",
    tag: "5 same suit",
    summary:
      "Any five cards of the same suit, not in sequence. Compare highest card down to the fifth.",
    cards: ["Ad", "Jd", "9d", "6d", "3d"],
    activeCount: 5,
  },
  {
    rank: 6,
    name: "Straight",
    tag: "5 in sequence",
    summary:
      "Five consecutive cards of mixed suits. Ace plays high (10–A) or low (A–5).",
    cards: ["Tc", "9d", "8h", "7s", "6c"],
    activeCount: 5,
  },
  {
    rank: 7,
    name: "Three of a kind",
    tag: "3 of a kind",
    summary:
      "Three cards of the same rank plus two kickers. Higher set wins, then kickers.",
    cards: ["8s", "8h", "8d", "Kc", "4s"],
    activeCount: 3,
  },
  {
    rank: 8,
    name: "Two pair",
    tag: "2 pairs",
    summary:
      "Two different pairs plus one kicker. Higher top pair wins, then second pair, then kicker.",
    cards: ["Js", "Jh", "5d", "5c", "As"],
    activeCount: 4,
    groupSplit: 2,
  },
  {
    rank: 9,
    name: "One pair",
    tag: "1 pair",
    summary:
      "Two cards of the same rank plus three kickers. Higher pair wins, then kickers.",
    cards: ["Ts", "Th", "Ad", "7c", "3s"],
    activeCount: 2,
  },
  {
    rank: 10,
    name: "High card",
    tag: "Highest card",
    summary:
      "When no hand above applies, your highest card plays—then the next highest.",
    cards: ["As", "Jd", "8c", "5h", "2s"],
    activeCount: 1,
  },
];

function SuitPath({
  suit,
  x,
  y,
  size,
  fill,
}: {
  suit: string;
  x: number;
  y: number;
  size: number;
  fill: string;
}) {
  const s = size / 24;
  const tx = x - size / 2;
  const ty = y - size / 2;
  switch (suit) {
    case "s":
      return (
        <path
          d="M12 2C9.2 6.3 4 10.1 4 14.3c0 2.5 1.9 4.3 4.2 4.3 1.4 0 2.5-.6 3.1-1.6-.1 1.8-.8 3.4-2.1 4.5h5.6c-1.3-1.1-2-2.7-2.1-4.5.6 1 1.7 1.6 3.1 1.6 2.3 0 4.2-1.8 4.2-4.3C20 10.1 14.8 6.3 12 2z"
          transform={`translate(${tx} ${ty}) scale(${s})`}
          fill={fill}
        />
      );
    case "h":
      return (
        <path
          d="M12 21.2C11.4 20.6 4 14.6 4 9.3 4 6.2 6.3 4 9.1 4c1.3 0 2.3.6 2.9 1.6C12.6 4.6 13.6 4 14.9 4 17.7 4 20 6.2 20 9.3c0 5.3-7.4 11.3-8 11.9z"
          transform={`translate(${tx} ${ty}) scale(${s})`}
          fill={fill}
        />
      );
    case "d":
      return (
        <path
          d="M12 2.2 19.6 12 12 21.8 4.4 12 12 2.2z"
          transform={`translate(${tx} ${ty}) scale(${s})`}
          fill={fill}
        />
      );
    default:
      return (
        <path
          d="M12 3a3.7 3.7 0 0 0-3.7 3.7c0 1.1.5 2.1 1.3 2.8A3.7 3.7 0 0 0 4 12.8a3.7 3.7 0 0 0 3.7 3.7c1.4 0 2.6-.8 3.2-1.9-.1 2.2-.8 4.2-2.2 5.4h6.6c-1.4-1.2-2.1-3.2-2.2-5.4.6 1.1 1.8 1.9 3.2 1.9a3.7 3.7 0 0 0 3.7-3.7 3.7 3.7 0 0 0-5.6-3.3c.8-.7 1.3-1.7 1.3-2.8A3.7 3.7 0 0 0 12 3z"
          transform={`translate(${tx} ${ty}) scale(${s})`}
          fill={fill}
        />
      );
  }
}

function HandIllustration({ ranking }: { ranking: HandRanking }) {
  const cardW = 50;
  const cardH = 70;
  const gap = 8;
  const splitExtra = ranking.groupSplit ? 6 : 0;
  const kickerExtra =
    ranking.activeCount < 5 ? 6 : 0;
  const padX = 8;
  const totalW =
    padX * 2 +
    5 * cardW +
    4 * gap +
    splitExtra +
    kickerExtra;
  const totalH = 84;

  const activeSpoken = ranking.cards
    .slice(0, ranking.activeCount)
    .map((c) => cardName(c))
    .join(", ");
  const kickerCards = ranking.cards.slice(ranking.activeCount);
  const spoken = kickerCards.length
    ? `${activeSpoken}; ${kickerCards.length === 1 ? "kicker" : "kickers"}: ${kickerCards.map((c) => cardName(c)).join(", ")}`
    : activeSpoken;

  let cursorX = padX;
  const positions = ranking.cards.map((_, i) => {
    if (i > 0) {
      cursorX += cardW + gap;
      if (ranking.groupSplit && i === ranking.groupSplit) {
        cursorX += splitExtra;
      }
      if (ranking.activeCount < 5 && i === ranking.activeCount) {
        cursorX += kickerExtra;
      }
    }
    return cursorX;
  });

  return (
    <svg
      className="hand-svg"
      viewBox={`0 0 ${totalW} ${totalH}`}
      role="img"
      aria-label={`${ranking.name} example hand: ${spoken}`}
    >
      {ranking.cards.map((card, i) => {
        const rank = card[0] === "T" ? "10" : card[0];
        const suit = card[1];
        const isRed = suit === "h" || suit === "d";
        const active = i < ranking.activeCount;
        const x = positions[i];
        const y = active ? 5 : 10;
        const ink = isRed ? "#ab4943" : "#174b3d";

        return (
          <g
            key={`${ranking.rank}-${card}-${i}`}
            opacity={active ? 1 : 0.52}
          >
            <rect
              x={x}
              y={y + 2}
              width={cardW}
              height={cardH}
              rx={7}
              fill="#123326"
              opacity={active ? 0.1 : 0.05}
            />
            <rect
              x={x}
              y={y}
              width={cardW}
              height={cardH}
              rx={7}
              fill={active ? "#fffdf7" : "#f3f2ea"}
              stroke={active ? "#c3a567" : "#cfd4c2"}
              strokeWidth={active ? 1.5 : 1}
            />
            <text
              x={x + 6}
              y={y + 19}
              fill={ink}
              fontFamily="'Instrument Serif', Georgia, serif"
              fontSize={rank === "10" ? 16 : 18}
              fontWeight={600}
              letterSpacing={rank === "10" ? -0.8 : 0}
            >
              {rank}
            </text>
            <SuitPath suit={suit} x={x + 12} y={y + 29} size={10} fill={ink} />
            <SuitPath
              suit={suit}
              x={x + cardW - 16}
              y={y + cardH - 18}
              size={22}
              fill={ink}
            />
          </g>
        );
      })}
    </svg>
  );
}

export function HandRankingsGuide() {
  return (
    <section className="ranking-panel" aria-labelledby="hand-hierarchy-heading">
      <div className="ranking-header">
        <div>
          <p className="eyebrow">KEEP THIS CLOSE</p>
          <h2 id="hand-hierarchy-heading">The hand hierarchy.</h2>
          <p>
            From the strongest five-card hand to the simplest. Highlighted cards
            make the hand; faded cards are kickers that break ties.
          </p>
        </div>
        <div className="ranking-legend" aria-label="Card highlight key">
          <span className="legend-chip active">
            <i /> Makes the hand
          </span>
          <span className="legend-chip kicker">
            <i /> Kicker
          </span>
        </div>
      </div>

      <ol className="ranking-grid">
        {HAND_RANKINGS.map((hand) => {
          const beats = 10 - hand.rank;
          const strengthPct = (11 - hand.rank) * 10;
          return (
            <li className="ranking-card" key={hand.name}>
              <div className="ranking-card-top">
                <div className="ranking-title-group">
                  <span className="ranking-num">
                    {String(hand.rank).padStart(2, "0")}
                  </span>
                  <h3>{hand.name}</h3>
                </div>
                <span className="ranking-tag">{hand.tag}</span>
              </div>

              <div className="ranking-hand-visual">
                <HandIllustration ranking={hand} />
              </div>

              <p className="ranking-desc">{hand.summary}</p>

              <div className="ranking-meter" aria-hidden="true">
                <div className="ranking-meter-track">
                  <div
                    className="ranking-meter-fill"
                    style={{ width: `${strengthPct}%` }}
                  />
                </div>
                <span>
                  {beats === 0
                    ? "Baseline hand"
                    : beats === 9
                      ? "Beats all 9 hands below"
                      : `Beats ${beats} ${beats === 1 ? "hand" : "hands"} below`}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
