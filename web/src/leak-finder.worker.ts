/// <reference lib="webworker" />
import { findSessionLeaks } from "./leak-finder";
import type { SavedHand } from "./types";

self.onmessage = ({ data }: MessageEvent<SavedHand[]>) => {
  self.postMessage({ leaks: findSessionLeaks(data) });
};
