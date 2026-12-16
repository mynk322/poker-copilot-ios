import assert from "node:assert/strict";
import { test } from "node:test";
import { assignCards } from "./recognition/layout";
import type { Detection } from "./recognition/layout";
import { occupiedSeats } from "./recognition/seats";
import { decodeCards, fromCrop, mergeCropViews } from "./recognition/card-detector";
import { DETECTOR_ACCEPT } from "./recognition/card-threshold";
import { hasDigitalCardFaces } from "./recognition/faces";

const card = (value: string, x: number, y: number, confidence = 0.9): Detection =>
  ({ card: value, x, y, width: 0.06, height: 0.10, confidence });

test("routes a single upright digital card without requiring an aligned pair", () => {
  const face = card("As", 0.50, 0.68, 0.65);
  assert.equal(hasDigitalCardFaces([face]), true);
  assert.equal(hasDigitalCardFaces([{ ...face, card: null }]), false);
});

test("fallback seat OCR needs independent poker text before reporting a count", () => {
  const stacks = [
    { text: "$280", x: 0.15, y: 0.4 },
    { text: "$510", x: 0.83, y: 0.42 },
  ];
  assert.equal(occupiedSeats(stacks, false, true), null);
  assert.equal(occupiedSeats([...stacks, { text: "Fold", x: 0.3, y: 0.94 }], false, true)?.count, 2);
});

test("decodes shared labels, suppresses overlaps across classes, and keeps uncertain reads", () => {
  const scores = new Float32Array(4 * 52);
  scores[51] = 0.92;
  scores[52] = 0.83;
  scores[104 + 1] = 0.76;
  scores[156 + 2] = 0.05;
  const boxes = Float32Array.from([0.3,0.5,0.1,0.2, 0.31,0.5,0.1,0.2, 0.5,0.5,0.1,0.2, 0.7,0.5,0.1,0.2]);
  assert.deepEqual(decodeCards(scores, boxes).map((read) => read.card), ["As", "2d"]);
  const result = assignCards([
    card("As", 0.36, 0.44), card("2d", 0.425, 0.44, DETECTOR_ACCEPT - 0.01), card("5c", 0.49, 0.44),
  ], DETECTOR_ACCEPT);
  assert.equal(result.board[1]?.issue, "identity");
});

test("assigns an ordered board and the separate lower pair", () => {
  const result = assignCards([
    card("Kh", 0.54, 0.73), card("Jh", 0.50, 0.44),
    card("3s", 0.37, 0.44), card("As", 0.49, 0.73), card("Th", 0.435, 0.44),
    card("2h", 0.90, 0.47),
  ]);
  assert.deepEqual(result.board.map((read) => read?.card), ["3s", "Th", "Jh"]);
  assert.deepEqual(result.holeCards.map((read) => read?.card), ["As", "Kh"]);
  assert.equal(result.unassignedCards[0].issue, "position");
});

test("projects crop reads into the full image and requires a second view before using their position", () => {
  const crop = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
  const projected = fromCrop({ card: "2h", confidence: 0.98, x: 0.5, y: 0.5, width: 0.12, height: 0.2 }, crop);
  assert.deepEqual(projected, card("2h", 0.5, 0.5, 0.98));
  const row = [card("As", 0.44, 0.5), card("Kh", 0.56, 0.5)];
  const single = assignCards(mergeCropViews(row, [[projected]]), DETECTOR_ACCEPT);
  assert.equal(single.board.length, 0);
  assert.equal(single.unassignedCards.find((read) => read.card === "2h")?.issue, "identity");
  const wrong = { ...projected, card: "9s", confidence: 0.99 };
  const weakFull = { ...projected, confidence: 0.60 };
  assert.deepEqual(mergeCropViews([weakFull], [[wrong]]), [weakFull]);
  assert.equal(mergeCropViews([], [[weakFull], [projected]])[0].needsConfirmation, true);
  assert.deepEqual(mergeCropViews([projected], [[{ ...projected, x: 0.51, confidence: 0.99 }]]), [projected]);
  const verified = assignCards(mergeCropViews(row, [[projected], [projected], [wrong]]), DETECTOR_ACCEPT);
  assert.deepEqual(verified.board.map((read) => read?.card), ["As", "2h", "Kh"]);
});

test("leaves gaps in the board and flags low-confidence and duplicate identities", () => {
  const result = assignCards([
    card("As", 0.38, 0.44), card("2h", 0.445, 0.44, 0.55), card("6d", 0.575, 0.44),
    card("As", 0.49, 0.74), card("2s", 0.548, 0.74),
  ]);
  assert.deepEqual(result.board.map((read) => read?.issue ?? null), ["duplicate", "identity", null, null]);
  assert.equal(result.board[2], null);
  assert.equal(result.holeCards[0]?.issue, "duplicate");
});

test("keeps the river board when a distant sixth card is aligned with it", () => {
  const board = ["3s", "Th", "Jh", "2d", "5c"];
  const cards = board.map((code, i) => card(code, 0.34 + i * 0.065, 0.44));
  const result = assignCards([...cards, card("8s", 0.82, 0.44)]);
  assert.deepEqual(result.board.map((read) => read?.card), board);
  assert.equal(result.unassignedCards.find((read) => read.card === "8s")?.issue, "position");
  assert.equal(assignCards([...cards, card("8s", 0.665, 0.44)]).board.length, 0);
});

test("keeps the most even five-slot window when a sixth card is just past the river", () => {
  const board = ["3s", "Th", "Jh", "2d", "5c"];
  const step = 0.065;
  const cards = board.map((code, i) => card(code, 0.34 + i * step, 0.44));
  for (const distance of [1.45, 1.55, 2]) {
    const result = assignCards([...cards, card("8s", 0.34 + (4 + distance) * step, 0.44)]);
    assert.deepEqual(result.board.map((read) => read?.card), board);
    assert.deepEqual(result.unassignedCards.map(({ card, issue }) => [card, issue]), [["8s", "position"]]);
  }
});

test("keeps the missing slot despite aligned outliers beyond the board", () => {
  const result = assignCards([
    card("3s", 0.36, 0.44), card("Th", 0.425, 0.44),
    card("2d", 0.555, 0.44), card("5c", 0.62, 0.44),
    card("8s", 0.83, 0.44), card("8d", 0.895, 0.44),
  ]);
  assert.deepEqual(result.board.map((read) => read?.card ?? null), ["3s", "Th", null, "2d", "5c"]);
});

test("does not treat either side of one missing slot in an overlong row as a flop", () => {
  const cards = ["3s", "Th", "Jh", "2d", "5c", "8s"];
  const result = assignCards(cards.map((code, i) => card(code, 0.31 + (i < 3 ? i : i + 1) * 0.065, 0.44)));
  assert.deepEqual(result.board, []);
  assert.equal(result.unassignedCards.length, 6);
});

test("keeps all five community cards when one real spacing is tight", () => {
  const board = ["3s", "Th", "Jh", "2d", "5c"];
  const cards = board.map((code, i) => card(code, [0.33, 0.37, 0.435, 0.50, 0.565][i], 0.44));
  const result = assignCards([...cards, card("8s", 0.695, 0.44)]);
  assert.deepEqual(result.board.map((read) => read?.card), board);
});

test("keeps a clearly separated flop or turn despite six aligned detections", () => {
  for (const count of [3, 4]) {
    const board = ["3s", "Th", "Jh", "2d"].slice(0, count);
    const cards = board.map((code, i) => card(code, 0.36 + i * 0.06, 0.44));
    const outliers = ["8s", "8d", "9s"].slice(0, 6 - count)
      .map((code, i) => card(code, 0.79 + i * 0.08, 0.44));
    assert.deepEqual(assignCards([...cards, ...outliers]).board.map((read) => read?.card), board);
  }
});

test("can assign a hero pair that aligns with a slanted board", () => {
  const board = ["3s", "Th", "Jh", "2d", "5c"];
  const cards = board.map((code, i) => card(code, 0.26 + i * 0.06, 0.44 + i * 0.024));
  const result = assignCards([...cards, card("As", 0.61, 0.58), card("Kh", 0.67, 0.604)]);
  assert.deepEqual(result.board.map((read) => read?.card), board);
  assert.deepEqual(result.holeCards.map((read) => read?.card), ["As", "Kh"]);
});

test("does not assign part of a fan or Omaha-style four-card group to the hero", () => {
  const result = assignCards(["As", "2s", "3s", "4s"].map((code, i) => card(code, 0.39 + i * 0.06, 0.78)));
  assert.equal(result.holeCards.length, 0);
  assert.equal(result.unassignedCards.length, 4);
});

test("seat evidence excludes the pot, groups repeated seat badges and stays explicitly uncertain", () => {
  assert.deepEqual(occupiedSeats([
    { text: "$280", x: 0.15, y: 0.4 },
    { text: "$510", x: 0.83, y: 0.42 },
    { text: "Hero", x: 0.50, y: 0.74 },
    { text: "$470", x: 0.51, y: 0.77 },
    { text: "$900", x: 0.47, y: 0.41 },
    { text: "Vacant", x: 0.50, y: 0.2 },
  ]), { count: 3, confidence: 0.7, issue: "incomplete-table" });
  assert.equal(occupiedSeats([{ text: "$900", x: 0.47, y: 0.41 }]), null);
});

test("seat evidence accepts big blind amounts with and without a space", () => {
  assert.equal(occupiedSeats([
    { text: "25 BB", x: 0.15, y: 0.4 },
    { text: "30BB", x: 0.83, y: 0.42 },
  ])?.count, 2);
});

test("ten occupied OCR seats remain reviewable, but counts beyond table capacity do not", () => {
  const seats = Array.from({ length: 10 }, (_, i) => ({
    text: "$200", x: 0.5 + 0.4 * Math.cos(i * Math.PI / 5 - Math.PI / 2),
    y: 0.48 + 0.34 * Math.sin(i * Math.PI / 5 - Math.PI / 2),
  }));
  assert.equal(occupiedSeats([...seats, { text: "$900", x: 0.5, y: 0.4 }])?.count, 10);
  assert.equal(occupiedSeats([...seats, { text: "$200", x: 0.08, y: 0.73 }]), null);
});
