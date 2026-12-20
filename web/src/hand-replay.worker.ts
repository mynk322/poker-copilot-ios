/// <reference lib="webworker" />
import { replayDecision } from "./hand-replay";

self.onmessage = ({ data }) => {
  self.postMessage({ street: data.street, result: replayDecision(data.table) });
};
