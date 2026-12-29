import assert from "node:assert/strict";
import test from "node:test";
import { ADSENSE_CLIENT_ID, resolveAdSlot } from "./AdBanner";

const config = {
  VITE_ADSENSE_SLOT_PLAYBOOK: "10001",
  VITE_ADSENSE_SLOT_DAILY5: " 10002 ",
  VITE_ADSENSE_SLOT_SPRINT: "10003",
};

test("AdSense uses River's publisher ID", () => {
  assert.equal(ADSENSE_CLIENT_ID, "ca-pub-1349726962406037");
});

test("each banner resolves its own configured slot", () => {
  assert.equal(resolveAdSlot("playbook", undefined, config), "10001");
  assert.equal(resolveAdSlot("daily5", undefined, config), "10002");
  assert.equal(resolveAdSlot("sprint", undefined, config), "10003");
});

test("an explicit slot takes precedence and a blank slot falls back to config", () => {
  assert.equal(resolveAdSlot("playbook", " 20001 ", config), "20001");
  assert.equal(resolveAdSlot("daily5", " ", config), "10002");
});

test("missing or blank config leaves the banner without a slot ID", () => {
  assert.equal(resolveAdSlot("sprint"), undefined);
  assert.equal(resolveAdSlot("sprint", undefined, { VITE_ADSENSE_SLOT_PLAYBOOK: "10001" }), undefined);
  assert.equal(resolveAdSlot("sprint", undefined, { VITE_ADSENSE_SLOT_SPRINT: " " }), undefined);
});
