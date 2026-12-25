/// <reference lib="webworker" />
import { savedPackURL, topToughestSpots } from './pack';

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ url: savedPackURL(topToughestSpots(data.hands)) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The pack could not be built.' });
  }
};
