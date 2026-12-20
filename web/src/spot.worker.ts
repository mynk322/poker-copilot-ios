/// <reference lib="webworker" />
import { analyze } from './engine';
import { compareChoices, seeded } from './spots';
import { whatIfSeed } from './what-if';
self.onmessage = ({ data }) => {
  try {
    const analysis = analyze(data.table, 4500, seeded(whatIfSeed(data.table)));
    self.postMessage({ analysis, choices: compareChoices(data.table, analysis) });
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : 'This spot could not be analyzed.' }); }
};
