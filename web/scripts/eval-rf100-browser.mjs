import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const manifest = process.argv[2];
if (!manifest) throw new Error("Usage: node scripts/eval-rf100-browser.mjs RF100_MANIFEST");
const url = process.env.RIVER_URL || "http://localhost:5173";
const photos = JSON.parse(await readFile(manifest, "utf8"));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || execFileSync("which", ["google-chrome"], { encoding: "utf8" }).trim(),
});
try {
  const page = await browser.newPage();
  const external = [];
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.isNavigationRequest() && request.url() === new URL("/", url).href) {
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>RF100 benchmark</title>" });
    }
    if (process.env.CARD_MODEL && request.url() === new URL("/recognition/cards.onnx", url).href
      && request.method() === "GET") return route.fulfill({ path: process.env.CARD_MODEL });
    if (new URL(request.url()).origin === new URL(url).origin && ["GET", "HEAD"].includes(request.method())) return route.continue();
    external.push(request.method());
    return route.abort();
  });
  await page.goto(url);
  await page.evaluate(async () => {
    window.detectCardsForBenchmark = (await import("/src/recognition/card-detector.ts")).detectSharedCards;
  });
  const results = {};
  for (const { image } of photos) {
    const content = await readFile(resolve(dirname(manifest), image));
    results[image] = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const picture = await createImageBitmap(new Blob([bytes]), { imageOrientation: "from-image" });
      try { return await window.detectCardsForBenchmark(picture); }
      finally { picture.close(); }
    }, content.toString("base64"));
  }
  if (external.length) throw new Error("Unexpected network requests during browser benchmark");
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
