import type { Detection, PlayerCount } from "./layout";
import { digitalFaces } from "./faces";
import { estimateVisiblePeople } from "./visible-people";
import { detectMultiScaleCards, recognitionAsset } from "./card-detector";

async function detect(photo: Blob): Promise<{ cards: Detection[]; screen: boolean; visiblePeople?: PlayerCount | null }> {
  const picture = await createImageBitmap(photo, { imageOrientation: "from-image" });
  try {
    const faceScale = Math.min(1, 1000 / Math.max(picture.width, picture.height));
    const faceCanvas = new OffscreenCanvas(Math.round(picture.width * faceScale), Math.round(picture.height * faceScale));
    const faceCtx = faceCanvas.getContext("2d", { willReadFrequently: true });
    if (!faceCtx) throw new Error("Canvas is unavailable.");
    faceCtx.drawImage(picture, 0, 0, faceCanvas.width, faceCanvas.height);
    const faces = digitalFaces(faceCtx.getImageData(0, 0, faceCanvas.width, faceCanvas.height));
    const screen = faces.some((a) => faces.some((b) => b.x > a.x && Math.abs(a.y - b.y) < 0.025
      && Math.abs(a.x - b.x) < 1.7 * Math.max(a.width, b.width) && Math.abs(a.height - b.height) < 0.03));
    if (screen) return { cards: faces, screen };
    const learned = await detectMultiScaleCards(picture);
    const visiblePeople = learned.filter((card) => !card.needsConfirmation && card.confidence >= 0.27).length >= 2
      ? await estimateVisiblePeople(picture, recognitionAsset("yunet.onnx")).catch(() => null) : null;
    return { cards: learned, screen: false, visiblePeople };
  } finally {
    picture.close();
  }
}

self.onmessage = ({ data }: MessageEvent<Blob>) => {
  void detect(data).then(
    (result) => self.postMessage(result),
    () => self.postMessage({ error: "Card recognition was unavailable." }),
  );
};
