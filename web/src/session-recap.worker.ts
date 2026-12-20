/// <reference lib="webworker" />
import { summarizeRecap } from "./session-recap";

self.onmessage = ({ data }) => {
  self.postMessage(summarizeRecap(data.session, data.hands, data.base));
};
