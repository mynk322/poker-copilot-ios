/// <reference lib="webworker" />
import { analyze } from './engine';
import { compareChoices, seeded, spotSeed } from './spots';
self.onmessage = ({ data }) => {
  try {
    const analysis = analyze(data.table, 4500, seeded(spotSeed(data.table)));
    self.postMessage({ analysis, choices: compareChoices(data.table, analysis) });
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : 'This spot could not be analyzed.' }); }
};
