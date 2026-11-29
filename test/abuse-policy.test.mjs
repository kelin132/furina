// Run the shipped policy directly; no live MongoDB or account data is used.
import test from "node:test";
import assert from "node:assert/strict";
import { DAY, evaluateAbuse, protectedSignal, suspendAccount, activeSuspension, restoreAccount } from "../lib/abuseCore.mjs";
import { createMemoryDb } from "./support/memoryMongo.mjs";
const NOW = Date.UTC(2026, 10, 29);
test("behavior flags are not proof and do not ban users", () => {
  const events = Array.from({ length: 6 }, (_, i) => ({ _id: String(i), actorId: `a${i % 3}`, peerId: "b", kind: "transfer", actorCreatedAt: NOW - DAY, at: NOW }));
  assert.equal(evaluateAbuse(events, NOW)[0].rule, "new-account-funnel");
  assert.equal(evaluateAbuse(events, NOW)[0].confidence, "review-required");
  assert.deepEqual(evaluateAbuse(events.map(e => ({ ...e, actorCreatedAt: null })), NOW), []);
  assert.deepEqual(evaluateAbuse([{ kind: "network", actorId: "a", peerId: "b", at: NOW }], NOW), []);
});
test("three-day suspensions expire on read and can be restored independently", async () => {
  const db = createMemoryDb({}), original = db.collection.bind(db);
  db.collection = name => ({ ...original(name), createIndex: async () => "fixture-index" });
  await suspendAccount(db, "a", "owner", "Reviewed exploitation evidence", NOW);
  assert.ok(await activeSuspension(db, "a", NOW + DAY));
  assert.ok(!await activeSuspension(db, "a", NOW + 3 * DAY));
  await restoreAccount(db, "a", "owner", NOW + DAY);
  assert.ok(!await activeSuspension(db, "a", NOW + DAY));
  assert.equal(db.data.users, undefined);
});
test("privacy signal hashes rotate without storing raw network information", () => {
  const key = Buffer.from("fixture-key-not-a-real-credential");
  assert.notEqual(protectedSignal(key, "network", "fixture-network", NOW), protectedSignal(key, "network", "fixture-network", NOW + DAY));
});
