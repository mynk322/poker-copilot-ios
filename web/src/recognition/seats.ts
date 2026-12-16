import type { PlayerCount } from "./layout";

export interface TextLine {
  text: string;
  x: number;
  y: number;
}

const amount = /^(?:[$€£]\s*|[sS](?=\d[.,]\d{2}$))?\d[\d,.\s]*(?:\s*(?:bb|k|m))?$/i;
const occupied = /^(?:hero|all[ -]?in|fold(?:ed)?|sitting out|waiting for bb)$/i;
const vacant = /^vac[ao]nt(?:\s+seat)?$/i;
const tableAction = /^(?:fold|check|call|raise|sit out)(?:\s+[\d.,$€£]+)?$/i;

export function occupiedSeats(lines: TextLine[], heroPair = false, requirePokerText = false): PlayerCount | null {
  if (requirePokerText && !lines.some(({ text }) =>
    occupied.test(text) || vacant.test(text) || tableAction.test(text) || /\d\s*bb$/i.test(text))) return null;
  const seats: { x: number; y: number; vacant: boolean; evidence: boolean }[] = [];
  for (const { text, x, y } of lines) {
    if (y < 0.11 || y > 0.88 || x < 0.035 || x > 0.965) continue;
    if (x > 0.25 && x < 0.75 && y > 0.275 && y < 0.65) continue;
    const empty = vacant.test(text);
    const stack = amount.test(text) && (/[€£$.,]/.test(text) || /\d{3}|\d\s*bb$/i.test(text));
    const state = occupied.test(text);
    if (!empty && !stack && !state) continue;
    const heroStrip = x > 0.34 && x < 0.66 && y > 0.71;
    const near = seats.find((seat) =>
      (Math.abs(seat.x - x) < 0.075 || (heroStrip && seat.x > 0.34 && seat.x < 0.66 && seat.y > 0.71))
      && Math.abs(seat.y - y) < 0.07);
    if (near) {
      near.vacant ||= empty;
      near.evidence ||= stack;
    } else {
      seats.push({ x, y, vacant: empty, evidence: stack });
    }
  }
  const filled = seats.filter((seat) => !seat.vacant);
  if (heroPair && !filled.some((seat) => seat.x > 0.33 && seat.x < 0.67 && seat.y > 0.64)) {
    filled.push({ x: 0.5, y: 0.76, vacant: false, evidence: false });
  }
  if (filled.length < 2 || filled.length > 10) return null;
  const left = filled.some((seat) => seat.x < 0.32);
  const right = filled.some((seat) => seat.x > 0.68);
  const hero = filled.some((seat) => seat.x > 0.33 && seat.x < 0.67 && seat.y > 0.64);
  const strong = filled.filter((seat) => seat.evidence).length;
  if (!left || !right) return null;
  return { count: filled.length, confidence: hero && strong >= filled.length - 1 ? 0.7 : 0.5, issue: "incomplete-table" };
}

export async function scanSeats(photo: Blob, heroPair: boolean, signal?: AbortSignal, requirePokerText = false): Promise<PlayerCount | null> {
  const picture = await createImageBitmap(photo, { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  const scale = Math.min(2, 1300 / picture.width);
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale * 0.88);
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(picture, 0, 0, canvas.width, Math.round(picture.height * scale));
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < frame.data.length; i += 4) {
      const light = Math.min(frame.data[i], frame.data[i + 1], frame.data[i + 2]);
      frame.data[i] = frame.data[i + 1] = frame.data[i + 2] = light > 120 ? 0 : 255;
    }
    ctx.putImageData(frame, 0, 0);
  } finally {
    picture.close();
  }
  const { createWorker, PSM } = await import("tesseract.js");
  const path = `${import.meta.env.BASE_URL}ocr`;
  const worker = await createWorker("eng", 1, {
    workerPath: `${path}/worker.min.js`,
    corePath: path,
    langPath: path,
    workerBlobURL: false,
  });
  let cancel: (() => void) | undefined;
  try {
    signal?.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    signal?.throwIfAborted();
    const result = worker.recognize(canvas, {}, { blocks: true, text: false });
    const { data } = signal ? await new Promise<Awaited<typeof result>>((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      void result.then(resolve, reject);
    }) : await result;
    const lines = (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((p) => p.lines.map((line) => ({
      text: line.text.trim(),
      x: (line.bbox.x0 + line.bbox.x1) / (2 * canvas.width),
      y: (line.bbox.y0 + line.bbox.y1) * 0.88 / (2 * canvas.height),
    }))));
    return occupiedSeats(lines, heroPair, requirePokerText);
  } finally {
    if (cancel) signal?.removeEventListener("abort", cancel);
    await worker.terminate();
  }
}
