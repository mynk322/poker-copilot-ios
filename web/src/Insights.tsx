import type { CSSProperties } from "react";
import type { Analysis } from "./engine";
import { HAND_NAMES, encode, evaluate } from "./evaluator";
import { Term } from "./glossary";
import { heroSeat, legal, pot, positionOf } from "./live";
import type { LiveHand } from "./live";
import { RANKS, SUITS, SYMBOLS } from "./types";
import type { Card } from "./types";

// ---- sprites --------------------------------------------------------------

/** One inline SVG sprite sheet; chips and the dealer button reference it with <use>. */
export function Sprites() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <defs>
        <symbol id="sp-chip" viewBox="0 0 32 32">
          <circle cx="16" cy="16" r="15" fill="currentColor" />
          <circle cx="16" cy="16" r="15" fill="none" stroke="#0000001f" strokeWidth="1" />
          {Array.from({ length: 6 }, (_, i) => (
            <rect key={i} x="14" y="1.2" width="4" height="6" rx="1" fill="#fffaf0" transform={`rotate(${i * 60} 16 16)`} />
          ))}
          <circle cx="16" cy="16" r="9.2" fill="none" stroke="#fffaf0" strokeWidth="1.4" strokeDasharray="2.4 2" />
          <circle cx="16" cy="16" r="6.5" fill="#ffffff26" />
        </symbol>
        <symbol id="sp-dealer" viewBox="0 0 32 32">
          <circle cx="16" cy="16" r="15" fill="#fffdf4" stroke="#bea361" strokeWidth="2" />
          <circle cx="16" cy="16" r="11" fill="none" stroke="#e5d6a8" strokeWidth="1" />
          <text x="16" y="21" textAnchor="middle" fontFamily="DM Sans, sans-serif" fontWeight="700" fontSize="14" fill="#174b3d">D</text>
        </symbol>
      </defs>
    </svg>
  );
}
const CHIP_COLORS = ["#c3a567", "#ab4943", "#2f6b55", "#3e5c8a", "#262c2a"];
export function Chip({ size = 16, tone = 0, className = "" }: { size?: number; tone?: number; className?: string }) {
  return (
    <svg className={`chip-sprite ${className}`} width={size} height={size} style={{ color: CHIP_COLORS[tone % CHIP_COLORS.length] }} aria-hidden="true">
      <use href="#sp-chip" />
    </svg>
  );
}
/** A small stack whose height grows with the amount (in big blinds). */
export function ChipStack({ amount, bb, size = 18 }: { amount: number; bb: number; size?: number }) {
  const count = Math.max(1, Math.min(5, Math.ceil(Math.log2(1 + amount / Math.max(bb, 1e-9)))));
  return (
    <span className="chip-stack-sprite" style={{ width: size, height: size + (count - 1) * 3 } as CSSProperties} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} style={{ bottom: i * 3 }}>
          <Chip size={size} tone={i} />
        </span>
      ))}
    </span>
  );
}
export function DealerButton({ size = 20 }: { size?: number }) {
  return (
    <svg className="dealer-sprite" width={size} height={size} aria-label="Dealer button">
      <use href="#sp-dealer" />
    </svg>
  );
}

// ---- percent helpers ------------------------------------------------------

export const pct = (x: number, exact: boolean) => `${(x * 100).toFixed(exact ? 1 : 1)}%`;
const label = (c: string) => `${c[0] === "T" ? "10" : c[0]}${SYMBOLS[c[1]]}`;
const heat = (eq: number) => {
  // red → gold → green, matching the River palette
  const stops = [
    [171, 73, 67],
    [195, 165, 103],
    [47, 125, 85],
  ];
  const t = Math.max(0, Math.min(1, eq));
  const [a, b, f] = t < 0.5 ? [stops[0], stops[1], t / 0.5] : [stops[1], stops[2], (t - 0.5) / 0.5];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(",")})`;
};

// ---- tips -----------------------------------------------------------------

export interface Tip {
  title: string;
  body: string;
  term?: string;
}
const RANK_ORDER = "23456789TJQKA";
/** The hero's made hand right now (HAND_NAMES index), before any more cards. */
function currentCategory(h: LiveHand) {
  const board = h.board.slice(0, [0, 3, 4, 5][h.street]).filter((c): c is Card => !!c);
  if (board.length < 3 || !h.hero.every(Boolean)) return -1;
  return Math.floor(evaluate([...(h.hero as Card[]), ...board].map(encode)) / 15 ** 5);
}
export function tipsFor(h: LiveHand, r: Analysis, money: (n: number) => string): Tip[] {
  const tips: Tip[] = [];
  const me = h.seats[heroSeat];
  const rules = legal(h, heroSeat);
  const total = pot(h);
  const eq = r.equity;
  const b = r.breakdown;
  const opponents = h.seats.filter((s, i) => i !== heroSeat && !s.folded).length;
  const nextName = h.street === 1 ? "turn" : "river";
  if (rules.toCall > 0) {
    const ratio = total / rules.toCall;
    tips.push({
      title: "Price check",
      term: "potOdds",
      body: `You put in ${money(rules.toCall)} to win ${money(total)} (${ratio.toFixed(1)} to 1). Calling breaks even at ${(r.required * 100).toFixed(0)}%; you have ${(eq * 100).toFixed(0)}%. ${eq >= r.required ? "The price is right on its own." : "You’d need future bets to make up the gap."}`,
    });
  }
  if (h.street >= 1 && h.street <= 2 && b.next.length) {
    const outs = b.next.filter((x) => x.equity >= Math.max(0.8, eq + 0.15));
    const scary = b.next.filter((x) => x.equity <= Math.min(0.35, eq - 0.25));
    if (outs.length >= 4 || (outs.length >= 2 && eq < 0.6)) {
      const rule = h.street === 1 ? Math.min(100, outs.length * 4) : Math.min(100, outs.length * 2);
      tips.push({
        title: "Count your outs",
        term: "outs",
        body: `${outs.length} cards would put you clearly ahead (e.g. ${outs.slice(0, 4).map((x) => label(x.card)).join(" ")}). Rule of ${h.street === 1 ? "4" : "2"}: ${outs.length} × ${h.street === 1 ? "4" : "2"} ≈ ${rule}% to hit by the ${h.street === 1 ? "river" : "river card"}.`,
      });
    } else if (scary.length >= 3 && eq >= 0.6 && rules.canRaise) {
      tips.push({
        title: "Protect your lead",
        body: `You’re ahead now, but ${scary.length} possible ${nextName} cards (like ${scary.slice(0, 4).map((x) => label(x.card)).join(" ")}) would flip it. Betting makes drawing hands pay to see them.`,
      });
    }
  }
  const effective = Math.min(me.stack, Math.max(0, ...h.seats.map((s, i) => (i === heroSeat || s.folded ? 0 : s.stack))));
  const spr = total > 0 ? effective / total : 99;
  if (h.street >= 1 && spr < 2.5 && effective > 0 && rules.canRaise)
    tips.push({ title: "You’re nearly committed", term: "spr", body: `Only ${spr.toFixed(1)}× the pot is left behind. Any big bet now means you’re effectively all-in, so decide now whether this hand is good enough to stack off.` });
  else if (h.street >= 1 && spr > 8 && currentCategory(h) === 1)
    tips.push({ title: "Deep stacks, careful with one pair", term: "spr", body: `There’s ${spr.toFixed(0)}× the pot left behind. One pair rarely wins a huge pot; keep it small unless you improve.` });
  if (opponents >= 3)
    tips.push({ title: "Crowded pot", body: `With ${opponents} opponents, someone often has a strong hand. Each extra player cuts your share; bluffs work less and value hands should be stronger.` });
  if (h.street === 0) {
    const [a, c] = [...(h.hero as Card[])].sort((x, y) => RANK_ORDER.indexOf(y[0]) - RANK_ORDER.indexOf(x[0]));
    const pos = positionOf(h, heroSeat);
    if (a[0] === c[0] && RANK_ORDER.indexOf(a[0]) < 8)
      tips.push({ title: "Small pairs want sets", term: "impliedOdds", body: `You’ll flop three of a kind about 1 time in 8. Calling to hit is best when you and your opponent have at least 15× the call behind.` });
    else if (a[1] === c[1] && Math.abs(RANK_ORDER.indexOf(a[0]) - RANK_ORDER.indexOf(c[0])) <= 2)
      tips.push({ title: "Suited and connected", body: "Plays well in position and in deeper pots: it makes straights and flushes that win big, but rarely wins with just a pair." });
    tips.push(
      ["BTN", "CO", "BTN/SB"].includes(pos)
        ? { title: "Late position edge", term: "position", body: `From ${pos} you act after most players on later streets, so you can play more hands and steal the blinds more often.` }
        : ["SB", "BB"].includes(pos)
          ? { title: "Out of position later", term: "position", body: "From the blinds you’ll act first after the flop. Prefer hands that make strong pairs or better rather than marginal ones." }
          : { title: "Early seat, tighter hands", term: "position", body: `From ${pos} many players act after you. Stick to strong hands${rules.canRaise ? "; raise them rather than calling" : ""}.` },
    );
  }
  const strong = b.categories.slice(2).reduce((x, y) => x + y, 0);
  if (h.street < 3 && strong > 0)
    tips.push({ title: "Where this hand goes", body: `By the river you’ll make two pair or better ${(strong * 100).toFixed(0)}% of the time${h.street === 0 ? "" : ` and stay at one pair or worse ${((1 - strong) * 100).toFixed(0)}%`}.` });
  return tips.slice(0, 2);
}

export function Tips({ tips }: { tips: Tip[] }) {
  if (!tips.length) return null;
  return (
    <div className="tips">
      <p className="dock-eyebrow">FOOD FOR THOUGHT</p>
      {tips.map((t, i) => (
        <div className="tip" key={t.title} style={{ "--d": `${120 + i * 90}ms` } as CSSProperties}>
          <span className="tip-n">{i + 1}</span>
          <div>
            <strong>{t.term ? <Term k={t.term}>{t.title}</Term> : t.title}</strong>
            <p>{t.body}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- how the number was produced -----------------------------------------

export function HowCalculated({ h, r, refining, opponents }: { h: LiveHand; r: Analysis; refining: boolean; opponents: string[] }) {
  const b = r.breakdown;
  const exact = b.method === "exact";
  const used = new Set<string>([...h.hero, ...h.board].filter((c): c is Card => !!c));
  const nextBy = new Map(b.next.map((x) => [x.card, x.equity]));
  const nextName = h.street === 1 ? "turn" : "river";
  const finishes = b.categories.map((x, i) => ({ name: HAND_NAMES[i], x })).filter((c) => c.x >= 0.005).reverse();
  const who = opponents.length === 1 ? opponents[0] : `${opponents.length} opponents`;
  return (
    <details className="how">
      <summary>
        How was {(r.equity * 100).toFixed(1)}% worked out?
      </summary>
      <div className="how-body">
        <p className="how-method">
          {exact ? (
            <>
              <b>
                <Term k="exact">Exact count</Term>.
              </b>{" "}
              {b.runouts > 1 ? `Every one of the ${b.runouts.toLocaleString()} ways the board can finish` : "The finished board"}, against each of the {b.combos.toLocaleString()} hands {who} could hold, weighted by how likely their style and actions make each one. Run it again and you get the same number.
            </>
          ) : (
            <>
              <b>
                <Term k="simulation">{refining ? "Quick estimate" : "Simulation"}</Term>.
              </b>{" "}
              {b.samples.toLocaleString()} random deals of {who}’s likely hands and the rest of the board.{" "}
              <Term k="margin">Margin</Term> ±{(b.margin * 100).toFixed(1)} points. {refining ? "Refining with a bigger run…" : "Too many combinations to count one by one here, so River samples them."}
            </>
          )}
        </p>
        <div className="wlt" role="img" aria-label={`Win ${(b.win * 100).toFixed(1)}%, tie ${(b.tie * 100).toFixed(1)}%, lose ${(b.lose * 100).toFixed(1)}%`}>
          <span className="w" style={{ width: `${b.win * 100}%` }} />
          <span className="t" style={{ width: `${b.tie * 100}%` }} />
          <span className="l" style={{ width: `${b.lose * 100}%` }} />
        </div>
        <p className="wlt-legend">
          <span><i className="w" /> Win {(b.win * 100).toFixed(1)}%</span>
          <span><i className="t" /> Tie {(b.tie * 100).toFixed(1)}%</span>
          <span><i className="l" /> Lose {(b.lose * 100).toFixed(1)}%</span>
        </p>
        <p className="how-formula">
          <Term k="equity">Win chance</Term> = win + half of ties = {(b.win * 100).toFixed(1)} + {(b.tie * 50).toFixed(1)} = <b>{(r.equity * 100).toFixed(1)}%</b>
        </p>
        {b.next.length > 0 && (
          <>
            <p className="how-h">If this card comes on the {nextName}…</p>
            <div className="heat" role="img" aria-label={`Win chance for each possible ${nextName} card`}>
              {SUITS.map((s) => (
                <div className="heat-row" key={s}>
                  {RANKS.map((rk) => {
                    const c = `${rk}${s}`;
                    const v = nextBy.get(c);
                    return (
                      <span key={c} className={`heat-cell ${used.has(c) ? "used" : ""} ${"hd".includes(s) ? "red" : ""}`} style={v === undefined ? undefined : { background: heat(v) }} title={v === undefined ? `${label(c)} is already out` : `${label(c)}: ${(v * 100).toFixed(1)}%`}>
                        {rk === "T" ? "10" : rk}
                        <i>{SYMBOLS[s]}</i>
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="heat-legend">
              <span style={{ background: heat(0) }} /> behind <span style={{ background: heat(0.5) }} /> coin flip <span style={{ background: heat(1) }} /> ahead · faded cards are already out
            </p>
          </>
        )}
        {h.street < 3 && finishes.length > 0 && (
          <>
            <p className="how-h">What you finish with by the river</p>
            <div className="finish">
              {finishes.map((f) => (
                <div key={f.name}>
                  <span>{f.name}</span>
                  <i style={{ width: `${Math.max(2, f.x * 100)}%` }} />
                  <b>{(f.x * 100).toFixed(1)}%</b>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="how-note">
          Nobody can see the other players’ cards, so “exact” means exact against the <Term k="range">range</Term> River assigns them. Their style and every bet, call and raise this hand shape that range.
        </p>
      </div>
    </details>
  );
}
