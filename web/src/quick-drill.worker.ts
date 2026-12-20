/// <reference lib="webworker" />
import { evaluateQuickDrillSpot } from "./quick-drill";
import type { LeakDrillSpot } from "./leak-drills";

self.onmessage = ({
  data,
}: MessageEvent<{ runId: number; spots: LeakDrillSpot[] }>) => {
  for (let index = 0; index < data.spots.length; index++) {
    const spot = data.spots[index];
    try {
      const evaluation = evaluateQuickDrillSpot(spot, 2500);
      self.postMessage({ runId: data.runId, index, spotId: spot.id, evaluation });
    } catch (error) {
      self.postMessage({
        runId: data.runId,
        index,
        spotId: spot.id,
        error:
          error instanceof Error
            ? error.message
            : "This sprint spot could not be evaluated.",
      });
    }
  }
};
