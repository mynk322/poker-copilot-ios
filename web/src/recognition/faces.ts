import type { Detection } from "./layout";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
}
const SIDE = 18;

function regions(mask: Uint8Array, width: number, height: number): Rect[] {
  const pending = new Int32Array(mask.length);
  const output: Rect[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    pending[0] = i;
    mask[i] = 0;
    let end = 1;
    let x0 = width, x1 = 0, y0 = height, y1 = 0;
    for (let j = 0; j < end; j++) {
      const idx = pending[j];
      const x = idx % width, y = Math.floor(idx / width);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      const visit = (next: number) => {
        if (mask[next]) { pending[end++] = next; mask[next] = 0; }
      };
      if (x > 0) visit(idx - 1);
      if (x + 1 < width) visit(idx + 1);
      if (y > 0) visit(idx - width);
      if (y + 1 < height) visit(idx + width);
    }
    if (end >= 4) output.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area: end });
  }
  return output;
}

function sample(mask: Uint8Array, width: number, rect: Rect) {
  const shape = new Float32Array(SIDE * SIDE);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const px = rect.x + (x + 0.5) * (rect.w - 1) / SIDE;
    const py = rect.y + (y + 0.5) * (rect.h - 1) / SIDE;
    const x0 = Math.floor(px), y0 = Math.floor(py);
    const x1 = Math.min(x0 + 1, rect.x + rect.w - 1), y1 = Math.min(y0 + 1, rect.y + rect.h - 1);
    shape[y * SIDE + x] = (1 - (py - y0)) * ((1 - (px - x0)) * mask[y0 * width + x0] + (px - x0) * mask[y0 * width + x1])
      + (py - y0) * ((1 - (px - x0)) * mask[y1 * width + x0] + (px - x0) * mask[y1 * width + x1]);
  }
  return shape;
}

type Template = { label: string; shape: Float32Array; ratio: number };
let templates: { ranks: Template[]; suits: Template[] } | undefined;

function getTemplates() {
  if (templates) return templates;
  const size = 80;
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas is unavailable.");
  const make = (label: string): Template | null => {
    const bytes = ctx.getImageData(0, 0, size, size).data;
    const mask = new Uint8Array(size * size);
    let x0 = size, x1 = 0, y0 = size, y1 = 0;
    for (let i = 0; i < mask.length; i++) {
      if (bytes[4 * i + 3] < 125) continue;
      mask[i] = 1;
      x0 = Math.min(x0, i % size); x1 = Math.max(x1, i % size);
      y0 = Math.min(y0, Math.floor(i / size)); y1 = Math.max(y1, Math.floor(i / size));
    }
    if (x1 <= x0 || y1 <= y0) return null;
    const rect = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area: 0 };
    return { label, shape: sample(mask, size, rect), ratio: rect.w / rect.h };
  };
  const ranks: Template[] = [], suits: Template[] = [];
  const drawRank = (label: string, symbol: string, face: string, weight: number) => {
    ctx.clearRect(0, 0, size, size);
    ctx.font = `${weight} 44px ${face}`;
    ctx.fillText(symbol, 2, 56);
    return make(label);
  };
  for (const face of ["Arial", "Georgia", "Verdana", "Times New Roman", "sans-serif"]) {
    for (const weight of [400, 700, 900]) {
      for (const rank of "AKQJT98765432") {
        for (const glyph of rank === "T" ? ["T", "10"] : [rank]) {
          const template = drawRank(rank, glyph, face, weight);
          if (template) ranks.push(template);
        }
      }
    }
  }
  for (const face of ["serif", "sans-serif", "Arial", "DejaVu Sans", "Georgia"]) {
    for (const [label, symbol] of Object.entries({ s: "♠", h: "♥", c: "♣", d: "♦" })) {
      const template = drawRank(label, symbol + "\ufe0e", face, 700);
      if (template) suits.push(template);
    }
  }
  const paths = {
    s: "M16 0 C13 7 1 12 1 20 C1 29 13 29 15 24 C14 29 12 30 9 32 H23 C20 30 18 29 17 24 C19 29 31 29 31 20 C31 12 19 7 16 0Z",
    c: "M16 0 C6 0 5 12 12 15 C4 10 0 15 0 21 C0 29 10 31 15 24 C14 29 12 30 10 32 H22 C20 30 18 29 17 24 C22 31 32 29 32 21 C32 15 28 10 20 15 C27 12 26 0 16 0Z",
    h: "M16 5 C4 -6 -4 5 2 16 C6 23 13 28 16 32 C19 28 26 23 30 16 C36 5 28 -6 16 5Z",
    d: "M16 0 L32 16 L16 32 L0 16Z",
  };
  for (const [label, path] of [...Object.entries(paths),
    ["s", "M16 0 L29 14 C34 20 31 27 25 26 C22 26 19 24 17 22 Q18 29 25 32 H7 Q14 29 15 22 C12 26 3 29 1 23 C-1 20 1 16 5 12Z"],
  ]) {
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(10, 10);
    ctx.scale(1.6, 1.6);
    ctx.fill(new Path2D(path));
    ctx.restore();
    const template = make(label);
    if (template) suits.push(template);
  }
  return templates = { ranks, suits };
}

function match(shape: Float32Array, ratio: number, templates: Template[], allowed?: string) {
  const best = new Map<string, number>();
  for (const t of templates) {
    if (allowed && !allowed.includes(t.label)) continue;
    let mismatch = 0;
    for (let i = 0; i < shape.length; i++) mismatch += Math.abs(shape[i] - t.shape[i]);
    const score = 1 - mismatch / shape.length - Math.min(0.25, Math.abs(Math.log(t.ratio / ratio)) * 0.09);
    best.set(t.label, Math.max(best.get(t.label) ?? 0, score));
  }
  const [first, second] = [...best.entries()].sort((a, b) => b[1] - a[1]);
  return first && { label: first[0], score: first[1], margin: first[1] - (second?.[1] ?? 0) };
}

function readCard(image: ImageData, card: Rect, lightInk: boolean, border: number, softInk: boolean) {
  const { width, data } = image;
  const { w, h } = card;
  const mask = new Uint8Array(w * h);
  const colors = new Uint8Array(mask.length);
  for (let y = border; y < h - border; y++) for (let x = border; x < w - border; x++) {
    const j = ((y + card.y) * width + x + card.x) * 4;
    const lo = Math.min(data[j], data[j + 1], data[j + 2]);
    const hi = Math.max(data[j], data[j + 1], data[j + 2]);
    const i = y * w + x;
    if (lightInk ? lo >= 175 : softInk ? lo < 165 && (hi < 190 || hi - lo > 53)
      : lo < 124 && (hi < 148 || hi - lo > 53)) {
      mask[i] = 1;
      if (data[j] > data[j + 1] * 1.26 && data[j] > data[j + 2] * 1.22) colors[i] = 1;
      if (data[j + 2] > data[j] * 1.3 && data[j + 2] > data[j + 1] * 1.22) colors[i] = 2;
      if (data[j + 1] > data[j] * 1.26 && data[j + 1] > data[j + 2] * 1.23) colors[i] = 3;
    }
  }
  const pieces = regions(mask.slice(), w, h).filter((r) => r.w >= 2 && r.h >= 3);
  const rankCandidates = pieces.filter((r) =>
    r.x < w * 0.49 && r.y < h * 0.28 && r.h >= h * 0.12 && r.h <= h * 0.57
    && r.w <= w * 0.82 && r.area > r.w * r.h * 0.27,
  ).sort((a, b) => (a.y + a.x * 0.5) - (b.y + b.x * 0.5));
  const first = rankCandidates[0];
  if (!first) return null;
  const shapes = getTemplates();
  const second = first.w / first.h <= 0.55 && rankCandidates.slice(1).find((r) => r.x >= first.x + first.w && r.x - first.x - first.w < w * 0.12
    && Math.abs(r.y - first.y) <= 2 && Math.abs(r.h - first.h) <= 3);
  const rankBox = second ? {
    x: first.x, y: Math.min(first.y, second.y), w: second.x + second.w - first.x,
    h: Math.max(first.y + first.h, second.y + second.h) - Math.min(first.y, second.y),
    area: first.area + second.area,
  } : first;
  const rank = match(sample(mask, w, rankBox), rankBox.w / rankBox.h, shapes.ranks);
  if (!rank || rank.score < 0.70) return null;
  const colorOf = (rect: Rect) => {
    const bins = [0, 0, 0, 0];
    for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) {
      const i = y * w + x;
      if (mask[i]) bins[colors[i]]++;
    }
    const total = bins.reduce((sum, n) => sum + n, 0);
    const dominant = bins.indexOf(Math.max(...bins));
    return bins[dominant] / total >= 0.55 ? dominant : -1;
  };
  const rankColor = lightInk ? -1 : colorOf(first);
  const palette = rankColor < 0 ? undefined : ["sc", "hd", "d", "c"][rankColor];
  const rightOfRank = (r: Rect) => r.x >= rankBox.x + rankBox.w && r.x - rankBox.x - rankBox.w <= w * 0.22
    && Math.abs(r.y + r.h / 2 - rankBox.y - rankBox.h / 2) <= rankBox.h * 0.35;
  const suitCandidates = pieces.filter((r) =>
    (rightOfRank(r) || r.y + 1 >= rankBox.y + rankBox.h) && r.y <= h * 0.74 && r.w >= w * 0.1 && r.h >= h * 0.1
    && r.w <= w * 0.87 && r.h <= h * 0.64 && r.area > r.w * r.h * 0.35,
  ).map((r) => {
    const color = colorOf(r);
    if (rankColor >= 0 && color >= 0 && rankColor !== color) return null;
    const allowed = palette?.length === 1 && rankColor !== color ? undefined : palette;
    const guess = match(sample(mask, w, r), r.w / r.h, shapes.suits, allowed);
    if (!guess) return null;
    const isIndex = rightOfRank(r) || (Math.abs(r.x + r.w / 2 - rankBox.x - rankBox.w / 2) < w * 0.13
      && r.y - rankBox.y - rankBox.h < h * 0.15);
    return { ...guess, isIndex, score: guess.score + (isIndex ? 0.055 : 0) };
  }).filter((v) => v !== null).sort((a, b) => b.score - a.score);
  const suit = suitCandidates[0];
  if (!suit || suit.score < 0.74) return null;
  const pips = suitCandidates.filter((candidate) => !candidate.isIndex && candidate.score >= 0.82
    && candidate.margin >= 0.04 && candidate.label === suit.label).length;
  const corroborated = pips >= 2 && suitCandidates.some((candidate) => candidate.isIndex && candidate.label === suit.label);
  const reliable = suit.score >= 0.84 && (rank.score >= 0.73 && rank.margin >= 0.035 && suit.margin >= 0.048
    || corroborated && rank.score >= 0.71 && rank.margin >= 0.01 && suit.margin >= 0.015);
  const confidence = reliable
    ? Math.min(0.95, 0.74 + 0.8 * Math.min(rank.score - 0.73, suit.score - 0.84))
    : Math.min(0.69, 0.52 + rank.margin + suit.margin);
  return { card: rank.label + suit.label, confidence };
}

export function digitalFaces(image: ImageData): Detection[] {
  const { width, height, data } = image;
  const candidates: Detection[] = [];
  const unknown: Detection[] = [];
  const collect = (mask: Uint8Array, lightInk: boolean) => {
    for (const rect of regions(mask, width, height)) {
      const { x, y, w, h, area } = rect;
      if (w < Math.max(9, width * 0.014) || h < Math.max(12, height * 0.022) || w > width * 0.16 || h > height * 0.29) continue;
      if (w / h < 0.36 || w / h > 1.50 || area / (w * h) < (lightInk ? 0.65 : 0.47)) continue;
      const cx = (x + w / 2) / width, cy = (y + h / 2) / height;
      const box = { x: cx, y: cy, width: w / width, height: h / height };
      let reading = readCard(image, rect, lightInk, 1, false);
      if (!lightInk && (!reading || reading.confidence < 0.70)) {
        const alternate = readCard(image, rect, false, Math.max(1, Math.round(Math.min(w, h) * 0.04)), true);
        if (alternate && (!reading || alternate.confidence > reading.confidence)) reading = alternate;
      }
      if (!reading) {
        if (w / h > 0.55 && w / h < 0.98 && area / (w * h) > 0.51) {
          unknown.push({ ...box, card: null, confidence: 0.30 });
        }
        continue;
      }
      const previous = candidates.findIndex((c) => Math.abs(c.x - cx) < w / width * 0.35 && Math.abs(c.y - cy) < h / height * 0.35);
      if (previous < 0 || candidates[previous].confidence < reading.confidence) {
        const result = { ...reading, ...box };
        if (previous < 0) candidates.push(result);
        else candidates[previous] = result;
      }
    }
  };
  const colors = [0, 1, 2].map(() => new Uint8Array(width * height));
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    if (r >= 75 && r - Math.max(g, b) >= 36) colors[0][i] = 1;
    if (g >= 75 && g - Math.max(r, b) >= 36) colors[1][i] = 1;
    if (b >= 75 && b - Math.max(r, g) >= 36) colors[2][i] = 1;
  }
  for (const mask of colors) collect(mask, true);
  for (const cutoff of [159, 176, 199, 220]) {
    const light = new Uint8Array(width * height);
    for (let i = 0; i < light.length; i++) {
      light[i] = Number(Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) >= cutoff);
    }
    collect(light, false);
  }
  const found = [...candidates];
  for (const patch of unknown) {
    const near = (face: Detection) => Math.abs(face.y - patch.y) <= 0.085 * patch.height &&
      Math.abs(face.width / patch.width - 1) < 0.22 && Math.abs(face.height / patch.height - 1) < 0.17;
    const offsets = found.filter(near).map((face) => (face.x - patch.x) / patch.width);
    if (patch.y < 0.28 || patch.y > 0.61 || candidates.some((face) =>
      Math.abs(face.x - patch.x) < patch.width * 0.55 && Math.abs(face.y - patch.y) < patch.height * 0.43)) continue;
    if (offsets.filter((dx) => Math.abs(dx) >= 0.78 && Math.abs(dx) <= 2.6).length >= 2) candidates.push(patch);
  }
  return candidates;
}

export function hasDigitalCardFaces(faces: Detection[]) {
  return faces.some((face) => face.card !== null);
}
