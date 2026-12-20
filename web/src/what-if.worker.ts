/// <reference lib="webworker" />
import { analyze } from './engine';
import { seeded } from './spots';
import { whatIfSeed } from './what-if';

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ analysis: analyze(data.table, 4500, seeded(whatIfSeed(data.table))) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'This scenario could not be analyzed.' });
  }
};
