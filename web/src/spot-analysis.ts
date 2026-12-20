import { analyze } from "./engine";
import { compareChoices, seeded } from "./spots";
import type { TableState } from "./types";
import { whatIfSeed } from "./what-if";

export function analyzeSpot(table: TableState) {
  const analysis = analyze(table, 4500, seeded(whatIfSeed(table)));
  return { analysis, choices: compareChoices(table, analysis) };
}

export const canAssumeRiverRanges = (table: TableState, error: string) =>
  table.street === 3 && /River value\/bluff range needed/.test(error);

export const canChooseSpot = (table: TableState, ready: boolean, error: string, choiceFirst: boolean) =>
  ready || canAssumeRiverRanges(table, error) || (choiceFirst && !!error);
