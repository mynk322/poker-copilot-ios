import * as ort from "onnxruntime-web/wasm";
import type { Detection } from "./layout";

const SIZE = 320;
const RANKS = "23456789TJQKA";
const SUITS = "cdhs";
const CLASS_COUNT = RANKS.length * SUITS.length;
export const recognitionAsset = (name: string) => `${import.meta.env.BASE_URL}recognition/${name}`;

ort.env.wasm.numThreads = 1;
let session: Promise<ort.InferenceSession> | undefined;

async function createSession() {
  const response = await fetch(recognitionAsset("runtime.wasm.bin"));
  if (!response.ok || !response.body) throw new Error("Recognition runtime is unavailable.");
  ort.env.wasm.wasmBinary = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return ort.InferenceSession.create(recognitionAsset("cards.onnx"), { executionProviders: ["wasm"] });
}

function overlap(a: Detection, b: Detection) {
  const extent = (x: number, w: number, y: number, h: number) =>
    Math.max(0, Math.min(x + w / 2, y + h / 2) - Math.max(x - w / 2, y - h / 2));
  const area = extent(a.x, a.width, b.x, b.width) * extent(a.y, a.height, b.y, b.height);
  return area / (a.width * a.height + b.width * b.height - area);
}

export function decodeCards(scores: Float32Array, coordinates: Float32Array): Detection[] {
  const candidates: Detection[] = [];
  for (let i = 0; i < coordinates.length / 4; i++) {
    let best = 0;
    const offset = i * CLASS_COUNT;
    for (let j = 1; j < CLASS_COUNT; j++) {
      if (scores[offset + j] > scores[offset + best]) best = j;
    }
    const confidence = scores[offset + best];
    if (confidence < 0.10) continue;
    const [x, y, width, height] = coordinates.subarray(i * 4, i * 4 + 4);
    if (width <= 0 || height <= 0) continue;
    candidates.push({ x, y, width, height, card: RANKS[Math.floor(best / SUITS.length)] + SUITS[best % SUITS.length], confidence });
  }
  const cards: Detection[] = [];
  for (const candidate of candidates.sort((a, b) => b.confidence - a.confidence)) {
    if (!cards.some((card) => overlap(card, candidate) > 0.45)) cards.push(candidate);
  }
  return cards;
}

export async function detectSharedCards(picture: ImageBitmap): Promise<Detection[]> {
  const pending = session ??= createSession();
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is unavailable.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const plane = SIZE * SIZE;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let ch = 0; ch < 3; ch++) input[ch * plane + i] = data[i * 4 + ch] / 255;
  }
  const { confidence, coordinates } = await (await pending).run({ image: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) });
  return decodeCards(confidence.data as Float32Array, coordinates.data as Float32Array);
}
