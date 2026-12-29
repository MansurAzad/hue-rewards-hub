import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deliveryCharge,
  getSetting,
  settingsToLevelRewards,
  ORDER_STATUSES,
  statusTone,
  toCsv,
} from "../src/lib/format.ts";

// Owner rule (2026-12-29): 8 levels 100/80/50/20/20/20/20/30 = ৳340.
test("default commission levels total 340 taka", () => {
  const rewards = settingsToLevelRewards(undefined);
  assert.equal(rewards.length, 8);
  const total = rewards.reduce((s, r) => s + Number(r.label.replace(/[^\d]/g, "")), 0);
  assert.equal(total, 340);
});

test("getSetting falls back to defaults", () => {
  assert.equal(getSetting(undefined, "level1_fixed"), 100);
  assert.equal(getSetting({ level1_fixed: 55 }, "level1_fixed"), 55);
  assert.equal(getSetting(undefined, "unknown_key"), 0);
});

test("delivery charge inside/outside Dhaka and free delivery", () => {
  assert.equal(deliveryCharge(undefined, 500, true), 60);
  assert.equal(deliveryCharge(undefined, 500, false), 120);
  assert.equal(deliveryCharge({ free_delivery_min: 1000 }, 1000, false), 0);
  assert.equal(deliveryCharge({ free_delivery_min: 1000 }, 999, false), 120);
});

test("order status flow order and tones", () => {
  assert.deepEqual([...ORDER_STATUSES], ["pending", "confirmed", "shipped", "delivered", "cancelled"]);
  assert.equal(statusTone("delivered"), "text-accent");
  assert.equal(statusTone("cancelled"), "text-destructive");
  assert.equal(statusTone("pending"), "text-muted-foreground");
});

test("toCsv escapes commas and quotes", () => {
  assert.equal(toCsv([{ a: "x,y", b: 'q"z' }]), 'a,b\n"x,y","q""z"');
  assert.equal(toCsv([]), "");
});
