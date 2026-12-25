import { useEffect, useState } from "react";
import { ChevronRight, Eye, LoaderCircle } from "lucide-react";
import { Term } from "./glossary";
import type { Analysis } from "./engine";
import { heroSeat } from "./live";
import type { LiveHand } from "./live";
import { SWING, allInTable, describeOdds, describeRunout, hitChance, percent, runouts } from "./outs";
import type { Runout } from "./outs";
import { RANKS, SUITS, SYMBOLS, cardName } from "./types";
import type { Card } from "./types";

const face = (card: Card) => `${card[0] === "T" ? "10" : card[0]}${SYMBOLS[card[1]]}`;

/** The advisor gives no advice once Hero is all-in, but the runout still has odds. */
function useAllInEquity(h: LiveHand, needed: boolean, assume: boolean) {
  const [state, setState] = useState<{ result: Analysis | null; refining: boolean; error: string }>({ result: null, refining: false, error: "" });
  useEffect(() => {
    setState({ result: null, refining: false, error: "" });
    if (!needed) return;
    const worker = new Worker(new URL("./analysis.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => setState({ result: data.result ?? null, refining: !data.final, error: data.error ?? "" });
    worker.onerror = () => setState({ result: null, refining: false, error: "Analysis is unavailable." });
    worker.postMessage({ id: 0, table: allInTable(h, assume), precise: true, raiseAllowed: false, assumeTendencyRange: assume });
    return () => worker.terminate();
  }, [h, needed, assume]);
  return state;
}

export function OutsDrawer({ h, result: advised, loading, refining: advisedRefining, error: advisedError, hidden, onShow, onAssume }: {
  h: LiveHand;
  result: Analysis | null;
  loading: boolean;
  refining: boolean;
  error: string;
  hidden: boolean;
  onShow: () => void;
  onAssume: (() => void) | null;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Card | null>(null);
  const allIn = h.seats[heroSeat].stack === 0;
  const [assumed, setAssumed] = useState(false);
  const own = useAllInEquity(h, open && allIn, assumed);
  const result = allIn ? own.result : loading ? null : advised;
  const error = allIn ? own.error : advisedError;
  const refining = allIn ? own.refining : advisedRefining;
  const hero = h.hero as Card[];
  const board = h.board.slice(0, h.street === 1 ? 3 : 4) as Card[];
  const assumeRange = allIn ? (!assumed && /explicit ranges/i.test(error) ? () => setAssumed(true) : null) : onAssume;
  const flop = h.street === 1;
  const nextName = flop ? "turn" : "river";

  const body = () => {
    if (hidden)
      return (
        <button type="button" className="peek" onClick={onShow}>
          <Eye size={16} /> Show my cards to see outs
        </button>
      );
    const cards = runouts(hero, board, result);
    const unseen = cards.length;
    const byCard = new Map(cards.map((x) => [x.card, x]));
    const ranked = [...cards].sort((a, b) => (b.equity ?? 0) - (a.equity ?? 0));
    const outs = ranked.filter((x) => x.out);
    const groups: [string, string, Runout[]][] = result
      ? [
          ["clean", "Clean outs", outs.filter((x) => x.kind === "clean")],
          ["dirty", "Dirty outs", outs.filter((x) => x.kind === "dirty")],
        ]
      : [["plain", "Outs", outs]];
    const chosen = picked ? byCard.get(picked) : undefined;
    return (
      <>
        <p className="outs-method" role="status">
          {result ? (
            <>
              <b>{describeOdds(result.win, result.tie).replace(/^./, (c) => c.toUpperCase())}</b> now ·{" "}
              {result.breakdown.method === "exact" ? "exact count" : refining ? "quick estimate, refining…" : "simulated estimate (too many hands to count)"}
              {allIn && assumed && " · assumes a typical re-raising range"}
            </>
          ) : error ? (
            <>Win chances unavailable. {error}</>
          ) : (
            <><LoaderCircle className="spin" size={14} /> Counting runouts…</>
          )}
        </p>
        {!result && error && assumeRange && (
          <button type="button" className="secondary-button" onClick={assumeRange}>
            Estimate anyway with a typical range
          </button>
        )}
        <table className="outs-odds">
          <thead>
            <tr>
              <th scope="col">Hit an out</th>
              {flop && <th scope="col">Turn</th>}
              <th scope="col">River</th>
              {flop && <th scope="col">By river</th>}
            </tr>
          </thead>
          <tbody>
            {[...groups, ...(result ? [["all", "All outs", outs] as [string, string, Runout[]]] : [])].map(([key, label, list]) => (
              <tr key={key}>
                <th scope="row">{label} <b>{list.length}</b></th>
                {flop && <td>{percent(hitChance(list.length, unseen, 1))}</td>}
                <td>{percent(hitChance(list.length, flop ? unseen - 1 : unseen, 1))}</td>
                {flop && <td>{percent(hitChance(list.length, unseen, 2))}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {groups.map(([key, label, list]) => list.length > 0 && (
          <div key={key} className={`outs-list ${key}`}>
            <span>{label}</span>
            <ul aria-label={label}>
              {list.map((x) => <li key={x.card} className={"hd".includes(x.card[1]) ? "red" : ""}>{face(x.card)}</li>)}
            </ul>
          </div>
        ))}
        <p className="outs-note">
          <Term k="outs">Outs</Term> improve your hand beyond what they give the board.
          {result && " Clean: you win at least half the time after it. Dirty: it improves you, but you usually lose or can only split."}
          {flop && " River assumes the turn missed; by river counts today’s outs on either card."}
        </p>
        <p className="outs-h">{nextName} card heatmap</p>
        <div className="outs-heat" role="group" aria-label={`Win chance for each possible ${nextName} card`}>
          {SUITS.map((s) => (
            <div className="outs-heat-row" key={s}>
              {RANKS.map((r) => {
                const card = `${r}${s}`;
                const x = byCard.get(card);
                return (
                  <button
                    type="button"
                    key={card}
                    className={`outs-cell ${x?.tone ?? "used"} ${x?.flips ? "flips" : ""} ${x?.out ? "out" : ""}`}
                    disabled={!x}
                    aria-pressed={picked === card}
                    aria-label={`${cardName(card)}: ${x ? describeRunout(x) : "already out"}`}
                    onClick={() => setPicked(card)}
                  >
                    {r === "T" ? "10" : r}
                    <i>{SYMBOLS[s]}</i>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <p className="outs-picked" aria-live="polite">
          {chosen ? <><b>{face(chosen.card)}</b> {describeRunout(chosen)}</> : "Tap a card for its win chance."}
        </p>
        <ul className="outs-legend">
          <li><i className="best" /> Best: puts you ahead or adds {SWING * 100}+ points</li>
          <li><i className="scare" /> Scare: flips you behind or costs {SWING * 100}+ points</li>
          <li><i className="neutral flips" /> Ring: crosses 50%</li>
          <li><i className="neutral out" /> Dot: out</li>
        </ul>
      </>
    );
  };

  return (
    <section className="outs-drawer" aria-label="Outs and runouts" aria-live="off">
      <button type="button" className="outs-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={18} className={open ? "rot" : ""} />
        <span>Outs &amp; Runouts</span>
        <small>{nextName} card</small>
      </button>
      {open && <div className="outs-body">{body()}</div>}
    </section>
  );
}
