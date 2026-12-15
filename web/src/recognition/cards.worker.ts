import * as ort from "onnxruntime-web/wasm";
import type { Detection, PlayerCount } from "./layout";
import { digitalFaces } from "./faces";
import { estimateVisiblePeople } from "./visible-people";

const SIZE = 384;
const STRIDE = 8;
const GRID = SIZE / STRIDE;
const RANKS = "AKQJT98765432";
const SUITS = "shcd";

ort.env.wasm.numThreads = 1;
let session: Promise<ort.InferenceSession> | undefined;
const asset = (name: string) => `${import.meta.env.BASE_URL}recognition/${name}`;
let runtime: Promise<void> | undefined;
function prepareRuntime() {
  return runtime ??= (async () => {
    const response = await fetch(asset("runtime.wasm.bin"));
    if (!response.ok || !response.body) throw new Error("Recognition runtime is unavailable.");
    const wasm = response.body.pipeThrough(new DecompressionStream("gzip"));
    ort.env.wasm.wasmBinary = await new Response(wasm).arrayBuffer();
  })();
}

const sigmoid = (value: number) => 1 / (1 + Math.exp(-value));

function classify(list: Float32Array, offset: number, channels: number, i: number) {
  const values = Array.from({ length: channels }, (_, j) => list[(offset + j) * GRID * GRID + i]);
  const max = Math.max(...values);
  return { index: values.indexOf(max), confidence: 1 / values.reduce((sum, value) => sum + Math.exp(value - max), 0) };
}

function decode(logits: Float32Array, scaleX: number, scaleY: number): Detection[] {
  const candidates: Detection[] = [];
  for (let i = 0; i < GRID * GRID; i++) {
    const objectness = sigmoid(logits[i]);
    if (objectness < 0.32) continue;
    const rank = classify(logits, 5, RANKS.length, i);
    const suit = classify(logits, 18, SUITS.length, i);
    const confidence = Math.cbrt(objectness * rank.confidence * suit.confidence);
    if (confidence < 0.40) continue;
    const value = (channel: number) => logits[channel * GRID * GRID + i];
    const x = (i % GRID + sigmoid(value(1))) / GRID / scaleX;
    const y = (Math.floor(i / GRID) + sigmoid(value(2))) / GRID / scaleY;
    const width = Math.exp(Math.min(value(3), 4)) / GRID / scaleX;
    const height = Math.exp(Math.min(value(4), 4)) / GRID / scaleY;
    if (x > 1 || y > 1 || width < 0.017 || height < 0.025 || width > 0.48 || height > 0.55) continue;
    candidates.push({ x, y, width, height, card: RANKS[rank.index] + SUITS[suit.index], confidence });
  }
  const cards: Detection[] = [];
  for (const candidate of candidates.sort((a, b) => b.confidence - a.confidence)) {
    const duplicate = cards.some((card) =>
      Math.abs(card.x - candidate.x) < Math.min(card.width, candidate.width) * 0.48 &&
      Math.abs(card.y - candidate.y) < Math.min(card.height, candidate.height) * 0.45);
    if (!duplicate) cards.push(candidate);
    if (cards.length === 28) break;
  }
  return cards;
}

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
    const canvas = new OffscreenCanvas(SIZE, SIZE);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas is unavailable.");
    const scale = SIZE / Math.max(picture.width, picture.height);
    const width = Math.max(1, Math.round(picture.width * scale));
    const height = Math.max(1, Math.round(picture.height * scale));
    ctx.fillStyle = "#242424";
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(picture, 0, 0, width, height);
    const bytes = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const count = SIZE * SIZE;
    const input = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      for (let ch = 0; ch < 3; ch++) input[ch * count + i] = bytes[i * 4 + ch] / 255;
    }
    await prepareRuntime();
    session ??= ort.InferenceSession.create(asset("cards.onnx"), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    const { cards } = await (await session).run({ pixels: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) });
    const learned = decode(cards.data as Float32Array, width / SIZE, height / SIZE);
    const visiblePeople = learned.length >= 2
      ? await estimateVisiblePeople(picture, asset("yunet.onnx")).catch(() => null) : null;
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
