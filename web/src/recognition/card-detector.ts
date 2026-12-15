import * as ort from "onnxruntime-web/wasm";
import type { Detection } from "./layout";
import { DETECTOR_ACCEPT } from "./card-threshold";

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
  return mergeCards(candidates);
}

export function mergeCards(candidates: Detection[]): Detection[] {
  const cards: Detection[] = [];
  for (const candidate of [...candidates].sort((a, b) =>
    Number(Boolean(a.needsConfirmation)) - Number(Boolean(b.needsConfirmation)) || b.confidence - a.confidence)) {
    if (!cards.some((card) => overlap(card, candidate) > 0.45)) cards.push(candidate);
  }
  return cards;
}

type Crop = { x: number; y: number; width: number; height: number };

export function fromCrop(card: Detection, crop: Crop): Detection {
  return {
    ...card, x: crop.x + card.x * crop.width, y: crop.y + card.y * crop.height,
    width: card.width * crop.width, height: card.height * crop.height,
  };
}

export async function detectSharedCards(picture: ImageBitmap,
  crop: Crop = { x: 0, y: 0, width: 1, height: 1 }): Promise<Detection[]> {
  const pending = session ??= createSession();
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is unavailable.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, crop.x * picture.width, crop.y * picture.height,
    crop.width * picture.width, crop.height * picture.height, 0, 0, SIZE, SIZE);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const plane = SIZE * SIZE;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let ch = 0; ch < 3; ch++) input[ch * plane + i] = data[i * 4 + ch] / 255;
  }
  const { confidence, coordinates } = await (await pending).run({ image: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) });
  return decodeCards(confidence.data as Float32Array, coordinates.data as Float32Array)
    .filter((d) => (crop.x === 0 || d.x - d.width / 2 > 0.015)
      && (crop.y === 0 || d.y - d.height / 2 > 0.015)
      && (crop.x + crop.width === 1 || d.x + d.width / 2 < 0.985)
      && (crop.y + crop.height === 1 || d.y + d.height / 2 < 0.985))
    .map((d) => fromCrop(d, crop));
}

export async function detectMultiScaleCards(picture: ImageBitmap): Promise<Detection[]> {
  const full = await detectSharedCards(picture);
  const crops: Crop[] = [{ x: 0.20, y: 0.18, width: 0.60, height: 0.66 }];
  for (const y of [0, 0.38]) for (const x of [0, 0.38]) {
    crops.push({ x, y, width: 0.62, height: 0.62 });
  }
  const views = [];
  for (const crop of crops) views.push(await detectSharedCards(picture, crop));
  return mergeCropViews(full, views);
}

export function mergeCropViews(full: Detection[], views: Detection[][]): Detection[] {
  const candidates = views.flatMap((view, i) => view.map((card) => {
    const agrees = (other: Detection) => card.card === other.card
      && other.confidence >= DETECTOR_ACCEPT && overlap(card, other) > 0.45;
    if (full.some(agrees)) return null;
    const verified = card.confidence >= DETECTOR_ACCEPT
      && views.some((other, j) => j !== i && other.some(agrees));
    return { ...card, needsConfirmation: !verified };
  }).filter((card) => card !== null));
  return mergeCards([...full, ...candidates]);
}
