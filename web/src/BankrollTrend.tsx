import { useEffect, useId, useRef, useState } from "react";
import { Flame, TrendingUp, BookOpen } from "lucide-react";
import { bankrollPlot, summarizeBankroll, weeklyProgress } from "./bankroll";
import { bbFormat, currencyTotals, journalMoney } from "./journal";
import { buildLeakDrillDeck, masteredCount } from "./leak-drills";
import type { LeakDrillProgressMap } from "./leak-drills";
import { readTrainer } from "./spots";
import type { PokerSession, SavedHand } from "./types";

type Summary = ReturnType<typeof summarizeBankroll>;
const percentages = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });
const pointsFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const plotHeight = 150;

function BankrollCurve({ points, currency }: Summary) {
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(600);
  const [index, setIndex] = useState<number>();
  const id = useId();
  useEffect(() => {
    const svg = ref.current!;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const selected = index === undefined ? undefined : points[index];
  const { origin, coordinates } = bankrollPlot(points, width, plotHeight);
  const line = [origin, ...coordinates].map(({ x, y }, i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
  const area = `${line} L${coordinates.at(-1)!.x},${origin.y} Z`;
  const money = (value: number) => journalMoney(currency, value, true);
  const inspect = (event: React.PointerEvent<SVGSVGElement>) => {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const step = (coordinates.at(-1)!.x - origin.x) / points.length;
    if (step > 0) setIndex(Math.max(0, Math.min(points.length - 1, Math.round((x - origin.x) / step) - 1)));
  };
  return (
    <div className="bankroll-curve">
      <svg ref={ref} width="100%" height={plotHeight} viewBox={`0 0 ${Math.max(1, width)} ${plotHeight}`}
        role="slider" tabIndex={0} aria-label="Cumulative session profit and loss"
        aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={selected ? index! + 1 : 1}
        aria-valuetext={selected ? `${selected.title}, ${money(selected.cumulative)} cumulative` : `${points.length} session points`}
        onPointerMove={(event) => { if (event.pointerType === "mouse") inspect(event); }}
        onPointerUp={inspect}
        onFocus={() => setIndex((current) => current ?? 0)}
        onKeyDown={(event) => {
          const direction = ["ArrowLeft", "ArrowDown"].includes(event.key) ? -1
            : ["ArrowRight", "ArrowUp"].includes(event.key) ? 1 : 0;
          if (event.key === "Home") setIndex(0);
          else if (event.key === "End") setIndex(points.length - 1);
          else if (direction) setIndex((current) => Math.max(0, Math.min(points.length - 1, (current ?? 0) + direction)));
          else return;
          event.preventDefault();
        }}
      >
        <defs>
          {[true, false].map((positive) => (
            <g key={String(positive)}>
              <clipPath id={`${id}-clip-${positive}`}>
                <rect x={0} y={positive ? 0 : origin.y} width={width} height={positive ? origin.y : plotHeight - origin.y} />
              </clipPath>
              <linearGradient id={`${id}-fill-${positive}`} gradientUnits="userSpaceOnUse"
                x1={0} x2={0} y1={positive ? 0 : plotHeight} y2={origin.y} className={positive ? "positive" : "negative"}>
                <stop stopColor="currentColor" stopOpacity=".25" />
                <stop offset="100%" stopColor="currentColor" stopOpacity=".04" />
              </linearGradient>
            </g>
          ))}
        </defs>
        {[true, false].map((positive) => (
          <g key={String(positive)} className={positive ? "positive" : "negative"} clipPath={`url(#${id}-clip-${positive})`}>
            <path d={area} fill={`url(#${id}-fill-${positive})`} />
            <path d={line} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        ))}
        <line x1={origin.x} x2={width - 5} y1={origin.y} y2={origin.y} className="bankroll-zero" />
        <text x={7} y={origin.y} dominantBaseline="middle">0</text>
        {coordinates.map(({ x, y }, i) => (
          <circle key={points[i].id} cx={x} cy={y} r={index === i ? 5 : 3.5}
            className={points[i].cumulative < 0 ? "negative" : "positive"}
            fill="currentColor" stroke={index === i ? "var(--gold)" : undefined} strokeWidth="2" />
        ))}
      </svg>
      <div className="bankroll-inspect">
        {selected ? (
          <>
            <strong>{selected.title}</strong>
            <span>{new Date(`${selected.date}T12:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" })}</span>
            <span>{money(selected.net)} session · {money(selected.cumulative)} cumulative</span>
          </>
        ) : <span>Hover, tap or use arrow keys to inspect a session.</span>}
      </div>
    </div>
  );
}

function Metric({ label, value, context }: { label: string; value: string; context?: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd>{context && <dd className="metric-context">{context}</dd>}</div>;
}

export function BankrollTrend({ hands, sessions, currency, drillDays, leakProgress }: {
  hands: SavedHand[]; sessions: PokerSession[]; currency: string;
  drillDays: Set<string>; leakProgress: LeakDrillProgressMap;
}) {
  const currencies = currencyTotals(sessions).map((t) => t.currency);
  const [choice, setChoice] = useState(currency);
  const selectedCurrency = currencies.includes(choice) ? choice : currencies[0] ?? currency;
  const summary = summarizeBankroll(sessions, hands, selectedCurrency);
  const { streak, reviewed } = weeklyProgress(hands, readTrainer(), drillDays);
  const { spots } = buildLeakDrillDeck(hands);
  const { hourlyRate, bbPerHour, bbPerHundred, averageNet, adviceAlignment, alignmentDelta, biggestLeakImproved } = summary;
  const hasSessions = summary.points.length > 0;
  const money = (cents: number) => journalMoney(selectedCurrency, cents, true);
  const winRate = hourlyRate !== undefined ? {
    value: `${money(hourlyRate)}/hr`, context: "Timed sessions only",
  } : bbPerHundred !== undefined ? {
    value: `${bbFormat.format(bbPerHundred)} BB/100`, context: "Sessions with hands played and big blind",
  } : undefined;
  return (
    <div className="bankroll-progress">
      <section className="weekly-progress" aria-label="Weekly progress">
        <p className="eyebrow">Weekly progress</p>
        <div className="weekly-progress-items">
          <div><Flame size={20} aria-hidden="true" /><div><strong>{streak}-day streak</strong>
            <span>Daily Trainer · Quick Drills · Range Lab</span><span>{masteredCount(leakProgress, spots)}/{spots.length} drills mastered</span></div></div>
          <div><BookOpen size={20} aria-hidden="true" /><div><strong>{reviewed} reviewed</strong><span>Hands this week</span></div></div>
        </div>
      </section>
      <section className="performance-card bankroll-card" aria-label="Bankroll trend">
        <div className="journal-section-heading">
          <div><p className="eyebrow">Session P&amp;L</p><h2>Bankroll trend</h2></div>
          {currencies.length > 1 ? (
            <select aria-label="Bankroll currency" value={selectedCurrency} onChange={(e) => setChoice(e.target.value)}>
              {currencies.map((code) => <option key={code}>{code}</option>)}
            </select>
          ) : <TrendingUp size={22} strokeWidth={1.4} aria-hidden="true" />}
        </div>
        {hasSessions ? (
          <>
            <div className="bankroll-net">
              <strong className={summary.totalNet < 0 ? "negative" : "positive"}>{money(summary.totalNet)}</strong>
              <span>{selectedCurrency} cumulative</span>
            </div>
            <BankrollCurve key={selectedCurrency} {...summary} />
          </>
        ) : <p className="muted">Log a session to start your bankroll curve.</p>}
        {(hasSessions || adviceAlignment !== undefined) && (
          <dl className="bankroll-stats">
            {hasSessions && (
              <>
                <Metric label={winRate ? "Win rate" : "Avg. session P&L"}
                  value={winRate?.value ?? money(averageNet!)}
                  context={winRate?.context ?? "Log duration or hands played and big blind to see your win rate"} />
                <Metric label="BB/hr" value={bbPerHour === undefined ? "—" : `${bbFormat.format(bbPerHour)} BB/hr`}
                  context={bbPerHour === undefined ? "Log duration and big blind" : "Timed sessions with big blind"} />
                <Metric label="Sessions logged" value={String(summary.points.length)} />
              </>
            )}
            <Metric label="Advice alignment" value={adviceAlignment === undefined ? "—" : percentages.format(adviceAlignment)}
              context={alignmentDelta === undefined ? "All saved hands"
                : `${alignmentDelta > 0 ? "+" : ""}${pointsFormat.format(alignmentDelta * 100)} pp · recent vs earlier`} />
            <Metric label="Biggest leak improved" value={biggestLeakImproved?.action ?? "—"}
              context={biggestLeakImproved ? `${pointsFormat.format(biggestLeakImproved.drop * 100)} pp fewer action differences`
                : "No measured improvement yet"} />
          </dl>
        )}
      </section>
    </div>
  );
}
