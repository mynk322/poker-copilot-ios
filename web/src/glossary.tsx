import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

// Plain-language definitions for poker and River jargon.
export const GLOSSARY: Record<string, { term: string; def: string }> = {
  pot: { term: "Pot", def: "All the chips bet so far in this hand. The winner takes it." },
  toCall: { term: "To call", def: "How many more chips you must put in to match the biggest bet and stay in the hand." },
  stack: { term: "Stack", def: "The chips a player still has in front of them, not counting what is already in the pot." },
  buyIn: { term: "Buy-in", def: "The chips each player starts with when they sit down." },
  blinds: { term: "Blinds", def: "Forced bets posted before the cards are dealt, so there is always something to play for. The two players left of the button post them." },
  smallBlind: { term: "Small blind (SB)", def: "The smaller forced bet, posted by the player directly left of the button. Usually half the big blind." },
  bigBlind: { term: "Big blind (BB)", def: "The larger forced bet, posted two seats left of the button. Stack sizes are often measured in big blinds." },
  bbUnit: { term: "Big blinds", def: "Chips counted in units of the big blind. 100 big blinds at $1/$2 is $200." },
  button: { term: "Button (BTN)", def: "The dealer position, marked with a D chip. It acts last after the flop, which makes it the best seat. It moves one seat left every hand." },
  position: { term: "Position", def: "Where you sit relative to the button. Acting later means you see what others do before you decide." },
  UTG: { term: "Under the gun (UTG)", def: "The first player to act before the flop, directly left of the big blind. The hardest seat; play tight here." },
  "UTG+1": { term: "UTG+1", def: "One seat left of under the gun. Still early position." },
  "UTG+2": { term: "UTG+2", def: "Two seats left of under the gun. Early-middle position." },
  "UTG+3": { term: "UTG+3", def: "Three seats left of under the gun at a 10-player table. Middle position." },
  LJ: { term: "Lojack (LJ)", def: "Three seats right of the button. Middle position." },
  HJ: { term: "Hijack (HJ)", def: "Two seats right of the button. You can start playing a few more hands here." },
  CO: { term: "Cutoff (CO)", def: "Directly right of the button. The second-best seat; good for stealing the blinds." },
  BTN: { term: "Button (BTN)", def: "The dealer seat. Acts last after the flop, the most profitable position." },
  "BTN/SB": { term: "Button / small blind", def: "Heads-up, the button also posts the small blind. It acts first before the flop and last after it." },
  SB: { term: "Small blind (SB)", def: "Posts the small forced bet. Acts first after the flop, so it is a tough seat." },
  BB: { term: "Big blind (BB)", def: "Posts the big forced bet. Acts last before the flop and can check if nobody raised." },
  fold: { term: "Fold", def: "Give up your cards and any chips you have already put in. You are out of this hand." },
  check: { term: "Check", def: "Pass without betting. Only allowed when nobody has bet more than you this round." },
  call: { term: "Call", def: "Match the current bet to stay in the hand." },
  bet: { term: "Bet", def: "Put chips in when nobody else has this round. Others must call, raise, or fold." },
  raise: { term: "Raise", def: "Increase the current bet. Everyone else must then match the new amount or fold." },
  raiseTo: { term: "Raise to", def: "Your total bet for this round after raising, including anything you already put in. Raising to $12 over a $4 bet adds $8 more if you had $4 in." },
  minRaise: { term: "Minimum raise to", def: "The smallest total you are allowed to raise to. A raise must be at least as big as the last bet or raise. Example: facing a $6 bet that raised by $4, the minimum raise is to $10." },
  allIn: { term: "All-in", def: "Putting every chip you have left into the pot. You can't be forced out, but you can only win as much as you put in from each player." },
  equity: { term: "Equity", def: "Your chance of winning the pot if all the cards were dealt out now, counting ties as half. 60% equity means you'd win about 6 times in 10." },
  potOdds: { term: "Price to call (pot odds)", def: "The share of the final pot you are paying to call. If you need to call $10 into a $30 pot, you pay 10 ÷ 40 = 25%, so you need at least 25% equity." },
  callEV: { term: "Showdown call estimate (EV)", def: "Expected value: roughly how much you win or lose on average by calling, assuming no more betting. Positive is good." },
  preflop: { term: "Preflop", def: "The first betting round, after everyone gets two cards and before any shared cards are shown." },
  flop: { term: "Flop", def: "The first three shared cards, dealt face-up in the middle. Followed by a betting round." },
  turn: { term: "Turn", def: "The fourth shared card. Followed by a betting round." },
  river: { term: "River", def: "The fifth and final shared card. After its betting round comes the showdown." },
  board: { term: "Board", def: "The shared community cards in the middle that every player can use." },
  holeCards: { term: "Hole cards", def: "Your two private cards. Only you can see them." },
  showdown: { term: "Showdown", def: "After the last betting round, remaining players show their cards and the best five-card hand wins." },
  sidePot: { term: "Side pot", def: "When someone is all-in for less, extra bets between the others go into a separate pot the all-in player cannot win." },
  limp: { term: "Limp", def: "Just calling the big blind before the flop instead of raising." },
  threeBet: { term: "3-bet", def: "The first re-raise before the flop (the blinds count as the first bet, the open raise as the second)." },
  squeeze: { term: "Squeeze", def: "A re-raise after someone raised and at least one player called. It usually means a strong hand." },
  range: { term: "Range", def: "All the hands a player could have, given how they've played. River guesses ranges from player style and actions." },
  style: { term: "Player style", def: "How someone tends to play: tight players play few hands, loose or recreational players play many, aggressive ones bet and raise a lot. Newbies are brand new: they play any hand that looks nice and call too much." },
  Newbie: { term: "Newbie", def: "Brand new to poker. Plays any ace, any pair, picture cards and suited hands; limps and calls a lot, rarely raises, almost never bluffs. When a newbie bets big, believe them." },
  Nit: { term: "Nit", def: "A very tight player who enters few pots and folds often. Their raises tend to be strong." },
  TAG: { term: "TAG", def: "Tight-aggressive: plays a selective range and usually bets or raises when entering a pot." },
  LAG: { term: "LAG", def: "Loose-aggressive: plays more hands and pressures opponents with a wider mix of value and bluffs." },
  "Calling Station": { term: "Calling Station", def: "A player who calls too often with weaker hands and rarely raises. Bet for value rather than bluffing." },
  Maniac: { term: "Maniac", def: "An extremely aggressive player who bets and raises with many weak as well as strong hands." },
  effective: { term: "Effective stack", def: "The smaller of your stack and your opponent's. It's the most either of you can win from the other." },
  cbet: { term: "Continuation bet", def: "Betting the flop after you were the last to raise before it, continuing your show of strength." },
  dealer: { term: "Dealer button", def: "The D chip. It shows who is on the button this hand and moves one seat left after each hand." },
  outs: { term: "Outs", def: "Unseen cards that would improve your hand to a likely winner. The rule of 4 and 2: on the flop, outs × 4 ≈ your % to hit by the river; on the turn, outs × 2." },
  spr: { term: "Stack-to-pot ratio (SPR)", def: "Chips left behind divided by the pot. Low (under 3) means you're close to all-in already; high means there's plenty left to win or lose." },
  impliedOdds: { term: "Implied odds", def: "Chips you expect to win on later streets when you hit. They can justify a call the current price alone doesn't." },
  exact: { term: "Exact count", def: "River checked every remaining card combination against every hand the opponent could hold. No sampling, no randomness: the same table always gives the same number." },
  simulation: { term: "Simulation", def: "Too many combinations to list (before the flop, or against several players), so River deals the hand out tens of thousands of times at random and counts how often you win." },
  margin: { term: "Margin of error", def: "With 95% confidence the true win chance is within this many points of the number shown. More simulated deals make it smaller." },
  rebuy: { term: "Rebuy", def: "Buying in again for the same game, usually after losing your chips. River counts each buy-in to show your real profit or loss." },
  next: { term: "Next", def: "Records the default move for the player whose turn it is (a check when it's free, otherwise a fold) and passes the turn on." },
};

let closeOthers: ((id: string) => void)[] = [];

/** A dotted, tappable term. Hover or tap for a definition; tap anywhere else to dismiss. */
export function Term({ k, children, inline = true }: { k: keyof typeof GLOSSARY | string; children?: ReactNode; inline?: boolean }) {
  const entry = GLOSSARY[k];
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [box, setBox] = useState<{ left: number; top: number; above: boolean } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const hoverTimer = useRef<number>(0);
  useEffect(() => {
    const listener = (other: string) => {
      if (other !== id) {
        setOpen(false);
        setPinned(false);
      }
    };
    closeOthers.push(listener);
    return () => {
      closeOthers = closeOthers.filter((l) => l !== listener);
    };
  }, [id]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      setOpen(false);
      setPinned(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && (setOpen(false), setPinned(false));
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("scroll", away, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("scroll", away, true);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const width = Math.min(260, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 12));
    const above = r.bottom + 150 > window.innerHeight && r.top > 160;
    setBox({ left, top: above ? r.top - 8 : r.bottom + 8, above });
  }, [open]);
  if (!entry) return <>{children}</>;
  const show = () => {
    closeOthers.forEach((l) => l(id));
    setOpen(true);
  };
  return (
    <span
      ref={ref}
      className={`term ${inline ? "" : "block"}`}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(show, 180);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        window.clearTimeout(hoverTimer.current);
        if (!pinned) setOpen(false);
      }}
    >
      <span
        role="button"
        tabIndex={0}
        className="term-label"
        aria-describedby={open ? `${id}-def` : undefined}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (open && pinned) {
            setOpen(false);
            setPinned(false);
          } else {
            show();
            setPinned(true);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            open ? (setOpen(false), setPinned(false)) : (show(), setPinned(true));
          }
        }}
      >
        {children ?? entry.term}
      </span>
      {open && box && (
        <span
          id={`${id}-def`}
          role="tooltip"
          className={`term-pop ${box.above ? "above" : ""}`}
          style={{ left: box.left, top: box.top, width: Math.min(260, window.innerWidth - 24) }}
        >
          <strong>{entry.term}</strong>
          {entry.def}
        </span>
      )}
    </span>
  );
}
