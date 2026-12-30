import assert from "node:assert/strict";
import { test } from "node:test";
import { sitePageFromPath } from "./SiteInfo";

test("public information paths resolve to their page titles", () => {
  assert.equal(sitePageFromPath("/privacy")?.title, "Privacy Policy");
  assert.equal(sitePageFromPath("/about")?.title, "About");
  assert.equal(sitePageFromPath("/terms/")?.title, "Terms");
  assert.equal(sitePageFromPath("/contact")?.title, "Contact");
});

test("empty and unrecognized paths do not select information pages", () => {
  assert.equal(sitePageFromPath(""), undefined);
  assert.equal(sitePageFromPath("/"), undefined);
  assert.equal(sitePageFromPath("/privacy/missing"), undefined);
});
