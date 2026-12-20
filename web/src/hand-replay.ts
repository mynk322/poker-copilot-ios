import { analyze } from "./engine";
import { seeded } from "./spots";
import type { TableState } from "./types";
import { whatIfSeed } from "./what-if";

export interface ReplayDecision {
  equity: number;
  ev: number;
  action: ReturnType<typeof analyze>["action"];
  amount: number;
}

export type ReplayResult = { decision: ReplayDecision; error?: never } | { error: string; decision?: never };
type Swing = Pick<ReplayDecision, "equity" | "ev">;

export function replayDecision(table: TableState): ReplayResult {
  try {
    const { equity, callEV: ev, action, amount } = analyze(table, 4500, seeded(whatIfSeed(table)));
    return { decision: { equity, ev, action, amount } };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "This street could not be analyzed." };
  }
}

export function replaySwings(results: (ReplayResult | undefined)[]) {
  const biggest: Partial<Record<keyof Swing, number>> = {};
  const swings = results.map((result, street): Swing | undefined => {
    const previous = results[street - 1]?.decision;
    const current = result?.decision;
    if (!previous || !current) return;
    return { equity: current.equity - previous.equity, ev: current.ev - previous.ev };
  });
  for (const metric of ["equity", "ev"] as const) {
    let magnitude = 0;
    swings.forEach((swing, street) => {
      if (!swing || Math.abs(swing[metric]) <= magnitude) return;
      magnitude = Math.abs(swing[metric]);
      biggest[metric] = street;
    });
  }
  return { swings, biggest };
}
