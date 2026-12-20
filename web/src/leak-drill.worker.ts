/// <reference lib="webworker" />
import { evaluateLeakDrillSpot } from "./leak-drills";
import type { LeakDrillSpot } from "./leak-drills";

self.onmessage = ({
  data,
}: MessageEvent<{ id: number; spot: LeakDrillSpot; assumeUniformRiver?: boolean }>) => {
  try {
    const evaluation = evaluateLeakDrillSpot(data.spot, {
      assumeUniformRiver: data.assumeUniformRiver,
    });
    self.postMessage({ id: data.id, evaluation });
  } catch (error) {
    self.postMessage({
      id: data.id,
      error:
        error instanceof Error
          ? error.message
          : "This spot could not be evaluated.",
    });
  }
};
