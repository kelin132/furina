import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createMemoryDb } from "./support/memoryMongo.mjs";
const phone = "15550001111@s.whatsapp.net", discord = "discord:123456789012345678";
globalThis.abuseLinkedDb = createMemoryDb({
  users: [{ _id: phone, registered: true }],
  account_links: [{ whatsappId: phone, discordId: "123456789012345678", status: "active" }],
  account_suspensions: [{ _id: phone, status: "active", reason: "Reviewed exploitation", endsAt: new Date(Date.now() + 86400000) }],
});
let profileReads = 0;
const originalCollection = globalThis.abuseLinkedDb.collection.bind(globalThis.abuseLinkedDb);
globalThis.abuseLinkedDb.collection = name => {
  const col = originalCollection(name);
  return { ...col, findOne(query, options) {
    if (name === "users") profileReads++;
    return col.findOne(query, options);
  } };
};
registerHooks({ load(url, context, next) {
  if (url.endsWith("/lib/mongo.mjs")) return { format: "module", shortCircuit: true, source: "export const getDb=()=>globalThis.abuseLinkedDb;" };
  return next(url, context);
} });
const { canonicalModerationUser, getUserSuspension } = await import("../lib/abuseMonitor.mjs");
test("verified Discord and WhatsApp links share moderation without being flagged as alts", async () => {
  assert.equal((await canonicalModerationUser(discord)).accountId, phone);
  assert.equal((await canonicalModerationUser(phone)).accountId, phone);
  const before = profileReads;
  assert.equal((await getUserSuspension(discord)).reason, "Reviewed exploitation");
  assert.equal(profileReads, before, "suspension checks must not fetch an entire profile");
  assert.equal(globalThis.abuseLinkedDb.data.abuse_flags, undefined);
});

test("suspension state remains fresh while identity metadata is cached", async () => {
  globalThis.abuseLinkedDb.data.account_suspensions[0].status = "restored";
  assert.equal(Boolean(await getUserSuspension(discord)), false);
  globalThis.abuseLinkedDb.data.account_suspensions[0].status = "active";
  assert.equal((await getUserSuspension(discord)).reason, "Reviewed exploitation");
});
