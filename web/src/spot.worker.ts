/// <reference lib="webworker" />
import { analyzeSpot } from './spot-analysis';
self.onmessage = ({ data }) => {
  try {
    self.postMessage(analyzeSpot(data.table));
  } catch (error) { self.postMessage({ error: error instanceof Error ? error.message : 'This spot could not be analyzed.' }); }
};
