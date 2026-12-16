import { assignCards } from "./layout";
import type { Detection, ScanResult } from "./layout";
import { scanSeats } from "./seats";
import { DETECTOR_ACCEPT } from "./card-threshold";

function detectCards(photo: Blob, signal?: AbortSignal) {
  return new Promise<{ cards: Detection[]; screen: boolean; visiblePeople?: ScanResult["playerCount"] }>((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = new Worker(new URL("./cards.worker.ts", import.meta.url), { type: "module" });
    const cleanup = () => {
      worker.terminate();
      signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data }) => {
      cleanup();
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error("Card recognition was unavailable."));
    };
    worker.postMessage(photo);
  });
}

export async function recognizeTablePhoto(photo: Blob, signal?: AbortSignal): Promise<ScanResult> {
  const { cards, screen, visiblePeople } = await detectCards(photo, signal);
  const layout = assignCards(cards, screen ? undefined : DETECTOR_ACCEPT);
  const playerCount = visiblePeople ?? await scanSeats(photo, screen && layout.holeCards.length === 2, signal, !screen)
    .catch(() => null);
  signal?.throwIfAborted();
  if (playerCount?.issue === "visible-people") layout.warnings.push("Visible people may include spectators or miss players outside the frame.");
  else if (playerCount) layout.warnings.push("The seat estimate may omit players. Confirm the occupied seats.");
  else layout.warnings.push("Occupied seats could not be determined.");
  return { ...layout, playerCount };
}
