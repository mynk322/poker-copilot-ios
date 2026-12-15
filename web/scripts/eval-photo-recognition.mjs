import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const { baselineCommit, photos } = JSON.parse(
  await readFile(new URL("./photo-recognition-labels.json", import.meta.url), "utf8"),
);
const [directory, split = "held-out", rate = "1"] = process.argv.slice(2);
const url = process.env.RIVER_URL || "http://localhost:4173";
const baseline = process.env.BASELINE === "1";
const capture = process.env.SCREENSHOTS;
const screenshotPhoto = process.env.PHOTO_SCREENSHOT || "full_tilt.jpg";
if (!directory || !["tune", "held-out", "all"].includes(split) || !(Number(rate) >= 1)) {
  throw new Error("Usage: node scripts/eval-photo-recognition.mjs PHOTO_DIR [tune|held-out|all] [CPU_RATE]");
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME || execFileSync("which", ["google-chrome"], { encoding: "utf8" }).trim(),
});
const percentage = (a, b) => b ? `${a}/${b} (${(100 * a / b).toFixed(1)}%)` : "n/a";
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(p * sorted.length) - 1];
};

function summarize(rows, prefix) {
  const totals = Object.fromEntries(["hero", "board", "players"].map((field) => [
    field, { expected: 0, correct: 0, predicted: 0 },
  ]));
  for (const { label, prediction } of rows) {
    for (const field of ["hero", "board", "players"]) {
      const expected = label[field];
      const actual = prediction[field];
      if (expected === null) continue;
      const metric = totals[field];
      if (field === "players") {
        metric.expected++;
        metric.predicted += Number(actual !== null);
        metric.correct += Number(actual === expected);
        continue;
      }
      const readable = expected.filter((card) => card && !card.includes("?"));
      metric.expected += readable.length;
      if (field === "hero") {
        metric.predicted += actual.filter(Boolean).length;
        metric.correct += new Set(actual.filter((card) => readable.includes(card))).size;
      } else {
        for (const [i, card] of actual.entries()) {
          if (i >= expected.length || (expected[i] && !expected[i].includes("?"))) {
            metric.predicted += Number(Boolean(card));
            metric.correct += Number(Boolean(card) && card === expected[i]);
          }
        }
      }
    }
  }
  console.log(prefix, Object.fromEntries(Object.entries(totals).map(([field, tally]) => [
    field, { accuracy: percentage(tally.correct, tally.expected), precision: percentage(tally.correct, tally.predicted) },
  ])));
  console.log("Latency p50/p95:", ...[0.5, 0.95].map((p) => `${Math.round(percentile(rows.map((r) => r.ms), p))} ms`));
}

try {
  const rows = [];
  for (const [name, label] of Object.entries(photos)) {
    if (split !== "all" && label.split !== split) continue;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const external = [];
    await context.route("**/*", (route) => {
      const request = new URL(route.request().url());
      if (request.origin === new URL(url).origin && ["GET", "HEAD"].includes(route.request().method())) return route.continue();
      external.push(`${route.request().method()} ${request.origin}`);
      return route.abort();
    });
    const client = await context.newCDPSession(page);
    await client.send("Emulation.setCPUThrottlingRate", { rate: Number(rate) });
    await page.goto(url);
    await page.getByRole("button", { name: "Scan cards from a photo" }).click();
    const start = performance.now();
    const input = page.getByLabel("Upload poker table photo");
    await input.setInputFiles(resolve(directory, name));
    await page.locator(".ocr-status").waitFor();
    await page.waitForFunction(() => document.querySelector('input[aria-label="Upload poker table photo"]')?.disabled === false);
    const ms = performance.now() - start;
    if (!baseline && (await page.locator(".ocr-status").textContent()).includes("couldn’t read")) {
      throw new Error(`${name}: recognition failed for a valid test photo`);
    }
    const result = baseline ? { hero: [], board: [], players: null } : await page.evaluate(() => {
      const dialog = document.querySelector("dialog[open]");
      const read = (group) => [...dialog.querySelectorAll(`button[aria-label^="Confirm ${group} card"]`)]
        .map((button) => {
          const text = button.querySelector(".card-corner")?.textContent.trim() || "";
          const suit = { "♠": "s", "♥": "h", "♣": "c", "♦": "d" }[text.at(-1)];
          return suit ? text.slice(0, -1).trim().replace("10", "T") + suit : null;
        });
      return {
        hero: read("hole"),
        board: read("board"),
        players: Number(dialog.querySelector("[data-seat-estimate]")?.dataset.seatEstimate) || null,
      };
    });
    if (external.length) throw new Error(`${name}: unexpected requests: ${external.join(", ")}`);
    console.log(name, JSON.stringify(result), `${Math.round(ms)} ms`);
    rows.push({ label, prediction: result, ms });
    if (capture && name === screenshotPhoto) {
      await page.locator(".editor-groups").first().scrollIntoViewIfNeeded();
      await writeFile(resolve(capture, baseline ? "before.png" : "after.png"), await page.screenshot());
    }
    await context.close();
  }
  const unavailable = { hero: [], board: [], players: null };
  if (!baseline) {
    summarize(rows.map(({ label }) => ({ label, prediction: unavailable, ms: label.baselineSeconds * 1000 })),
      `Tester OCR baseline (${baselineCommit.slice(0, 7)}, desktop; ${split})`);
  }
  summarize(rows, `${baseline ? "OCR baseline" : "Recognizer"} (${split}, ${rate}× CPU throttle)`);
  if (split === "all") {
    summarize(rows.filter(({ label }) => label.split === "held-out"), `Held-out (${rate}× CPU throttle)`);
  }
  for (const kind of ["live", "online"]) {
    const group = rows.filter((r) => r.label.kind === kind);
    if (group.length) summarize(group, kind);
  }
} finally {
  await browser.close();
}
