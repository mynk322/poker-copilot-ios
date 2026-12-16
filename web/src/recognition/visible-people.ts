import { InferenceSession, Tensor } from "onnxruntime-web/wasm";
import type { PlayerCount } from "./layout";

const SIZE = 320;
interface Face {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

function intersects(a: Face, b: Face) {
  const area = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return area / (a.w * a.h + b.w * b.h - area) > 0.3;
}

export async function estimateVisiblePeople(picture: ImageBitmap, model: string): Promise<PlayerCount | null> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const scale = SIZE / Math.max(picture.width, picture.height);
  const width = Math.round(picture.width * scale), height = Math.round(picture.height * scale);
  ctx.drawImage(picture, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
  const plane = SIZE * SIZE;
  const bgr = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    bgr[i] = data[4 * i + 2]; bgr[i + plane] = data[4 * i + 1]; bgr[i + 2 * plane] = data[4 * i];
  }
  const session = await InferenceSession.create(model, { executionProviders: ["wasm"] });
  try {
    const outputs = await session.run({ input: new Tensor("float32", bgr, [1, 3, SIZE, SIZE]) });
    const found: Face[] = [];
    for (const stride of [8, 16, 32]) {
      const cls = outputs[`cls_${stride}`].data as Float32Array;
      const obj = outputs[`obj_${stride}`].data as Float32Array;
      const box = outputs[`bbox_${stride}`].data as Float32Array;
      const cols = SIZE / stride;
      for (let i = 0; i < cls.length; i++) {
        const score = Math.sqrt(Math.max(0, Math.min(1, cls[i])) * Math.max(0, Math.min(1, obj[i])));
        if (score < 0.8) continue;
        const w = Math.exp(box[i * 4 + 2]) * stride, h = Math.exp(box[i * 4 + 3]) * stride;
        const cx = (i % cols + box[i * 4]) * stride, cy = (Math.floor(i / cols) + box[i * 4 + 1]) * stride;
        if (cx < 0 || cx > width || cy < 0 || cy > 0.78 * height || h < 12) continue;
        found.push({ x: cx - w / 2, y: cy - h / 2, w, h, score });
      }
    }
    const faces: Face[] = [];
    for (const face of found.sort((a, b) => b.score - a.score)) {
      if (!faces.some((other) => intersects(face, other))) faces.push(face);
    }
    return faces.length >= 2 && faces.length <= 10
      ? { count: faces.length, confidence: 0.45, issue: "visible-people" } : null;
  } finally {
    await session.release();
  }
}
