import { useId, useState } from "react";
import { ChevronRight, Eye, LoaderCircle } from "lucide-react";
import type { Analysis } from "./engine";
import { Term } from "./glossary";
import type { LiveHand } from "./live";
import { percent } from "./outs";
import { runoutPlan, streetSizing } from "./street-plan";
import { cardName, SYMBOLS } from "./types";
import type { Card } from "./types";

type NextPlan = Extract<ReturnType<typeof runoutPlan>, { kind: "next" }>;

function RunoutGroup({ title, group }: { title: string; group: NextPlan["clean"] }) {
  return (
    <div className="street-plan-group">
      <h4>{title}</h4>
      {group.average === null || group.shift === null ? (
        <p>No evaluated cards in this group.</p>
      ) : (
        <>
          <p>{group.count} cards · {group.cleanOuts} clean outs · {group.dirtyOuts} dirty outs</p>
          <p><b>{percent(group.average)} average equity</b> ({group.shift > 0 ? "+" : ""}{(group.shift * 100).toFixed(1)} pts)</p>
          <ul className="street-plan-cards" aria-label={`${title} examples`}>
            {group.sample.map(({ card, equity }) => (
              <li key={card} title={cardName(card)}>
                {card[0] === "T" ? "10" : card[0]}{SYMBOLS[card[1]]} · {percent(equity)}
              </li>
            ))}
          </ul>
          <p>{group.recommendation}</p>
        </>
      )}
    </div>
  );
}

export function StreetPlanDrawer({ h, result, loading, refining, error, hidden, onShow, onAssume, money }: {
  h: LiveHand;
  result: Analysis | null;
  loading: boolean;
  refining: boolean;
  error: string;
  hidden: boolean;
  onShow: () => void;
  onAssume: (() => void) | null;
  money: (n: number) => string;
}) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const sizing = open && !hidden ? streetSizing(h) : null;
  const showEquityPlan = sizing && (!sizing.reason || sizing.reason === "unmatched");
  const equity = showEquityPlan && !loading ? result : null;
  const plan = sizing && equity ? runoutPlan(h.hero as Card[], h.board.slice(0, h.street + 2) as Card[], equity, sizing.zone) : null;

  return (
    <section className="street-plan-drawer" aria-label="Street Plan" aria-live="off">
      <button type="button" className="street-plan-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
        <ChevronRight size={18} className={open ? "rot" : ""} aria-hidden="true" />
        <span>Street Plan</span>
        <small>SPR &amp; sizing</small>
      </button>
      <div id={bodyId} className="street-plan-body" hidden={!open}>
        {open && hidden && (
          <button type="button" className="peek" onClick={onShow}>
            <Eye size={16} /> Show my cards to see street plan
          </button>
        )}
        {sizing && (
          <>
            <div className="street-plan-summary">
              <span className="street-plan-badge"><Term k="spr">SPR</Term> <b>{sizing.pot > 0 ? sizing.spr.toFixed(2) : "—"}</b></span>
              {sizing.pot > 0 && sizing.effectiveStack > 0 && (
                <p className="street-plan-depth"><b>{sizing.zone}</b> · {sizing.commitment}</p>
              )}
            </div>
            <p className="street-plan-note">{money(sizing.effectiveStack)} effective stack · {money(sizing.pot)} pot</p>
            <h3>Geometric sizing</h3>
            {sizing.reason ? (
              <p>{{
                "no-streets": "No betting streets left.",
                "no-stack": "No effective stack left to bet.",
                "no-pot": "Geometric sizing needs a non-zero pot.",
                unmatched: "Geometric sizing applies to an unopened street and does not include the outstanding call.",
              }[sizing.reason]}</p>
            ) : (
              <>
                <p className="street-plan-note">
                  {sizing.minBetFloored
                    ? `The ${money(h.config.bigBlind)} minimum bet changes the pot percentages. Later sizes use the updated pot and stack.`
                    : "Same share of the pot each street."}{" "}
                  Assumes one caller and no raises. These are planning sizes, not a recommendation to bet into action.
                </p>
                <table className="street-plan-sizes" aria-label="Geometric bet sizes">
                  <thead>
                    <tr><th scope="col">Street</th><th scope="col">Bet (% pot)</th><th scope="col">Pot if called</th><th scope="col">Stack left</th></tr>
                  </thead>
                  <tbody>
                    {sizing.steps.map((step) => (
                      <tr key={step.label}>
                        <th scope="row">{step.label}</th>
                        <td>{money(step.bet)}<small>{percent(step.potFraction)}</small></td>
                        <td>{money(step.potAfterCall)}</td>
                        <td>{money(step.stackLeft)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {showEquityPlan && (
              <>
                <h3>{h.street === 1 ? "Plan for the turn" : h.street === 2 ? "Plan for the river" : "River plan"}</h3>
                <p className="street-plan-note" role="status">
                  {equity ? (
                    <><b>{percent(equity.equity)} equity now</b> · {equity.breakdown.method === "exact" ? "exact count" : refining ? "quick estimate, refining…" : "simulated estimate"}</>
                  ) : error ? (
                    <>Equity plan unavailable. {error}</>
                  ) : (
                    <><LoaderCircle size={14} className="spin" /> Counting equity…</>
                  )}
                </p>
                {!equity && error && onAssume && (
                  <button type="button" className="secondary-button" onClick={onAssume}>Estimate anyway with a typical range</button>
                )}
                {equity && !plan && <p>No next-card equity is available yet.</p>}
                {plan?.kind === "river" && (
                  <p>{sizing.heroToCall > 0
                    ? "Facing a bet, compare your equity with the price to call rather than using an opening bet size."
                    : sizing.reason === "unmatched"
                      ? "Wait for the remaining players to respond to the current bet."
                      : plan.recommendation}</p>
                )}
                {plan?.kind === "next" && (
                  <>
                    <div className="street-plan-groups">
                      <RunoutGroup title="Clean runouts" group={plan.clean} />
                      <RunoutGroup title="Scary runouts" group={plan.scary} />
                    </div>
                    <p className="street-plan-note">
                      Groups match the Outs &amp; Runouts heatmap. A non-scare card can still be a dirty out.
                      {plan.unscored > 0 && ` ${plan.unscored} cards have no next-card equity.`}
                    </p>
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
