import test from "node:test";
import assert from "node:assert/strict";
import { resolveAccountIdentity, invalidateAccountIdentityCache } from "../lib/accountIdentity.mjs";
import { createMemoryDb } from "./support/memoryMongo.mjs";

test("identity resolution batches independent Mongo reads and coalesces concurrent requests", async () => {
  let active = 0;
  let peak = 0;
  let queries = 0;
  const userFindOptions = [];
  const db = {
    collection() {
      return {
        find(query, options) {
          if (options) userFindOptions.push(options);
          return {
            async toArray() {
              queries++;
              active++;
              peak = Math.max(peak, active);
              await new Promise(resolve => setTimeout(resolve, 5));
              active--;
              return [];
            },
          };
        },
      };
    },
  };
  const [first, simultaneous] = await Promise.all([
    resolveAccountIdentity(db, "263771234567@s.whatsapp.net"),
    resolveAccountIdentity(db, "263771234567@s.whatsapp.net"),
  ]);
  assert.deepEqual(first, simultaneous);
  assert.equal(queries, 3);
  assert.equal(peak, 3);
  assert.equal(userFindOptions[0].projection.identityAliases, 1);
  assert.equal(userFindOptions[0].projection.registered, 1);
  assert.equal(userFindOptions[0].projection.money, undefined);
  assert.equal(first.accountId, "263771234567@s.whatsapp.net");
  await resolveAccountIdentity(db, "263771234567@s.whatsapp.net");
  assert.equal(queries, 3, "only identity metadata is briefly cached between repeated commands");
});

function trackedDb() {
  const phone = "263771234567@s.whatsapp.net";
  const db = createMemoryDb({ users: [{ _id: phone, registered: true, money: 100, identityAliases: [phone], history: ["fixture-history".repeat(20000)] }] });
  const collection = db.collection.bind(db), stats = { graphReads: 0, documentReads: 0 };
  db.collection = name => {
    const col = collection(name);
    return { ...col,
      find(query, options) { stats.graphReads++; return col.find(query, options); },
      async findOne(query, options) { if (name === "users") stats.documentReads++; return col.findOne(query, options); },
    };
  };
  return { db, phone, stats };
}

test("metadata and full-profile consumers share one graph lookup, without caching wallet data", async () => {
  const { db, phone, stats } = trackedDb();
  const [identity, profile] = await Promise.all([
    resolveAccountIdentity(db, phone, null, { includeAccount: false }),
    resolveAccountIdentity(db, phone),
  ]);
  assert.equal(stats.graphReads, 3);
  assert.equal(stats.documentReads, 1);
  assert.equal(identity.account.money, undefined);
  assert.equal(identity.account.history, undefined);
  assert.equal(profile.account.money, 100);
  db.data.users[0].money = 175;
  profile.account.identityAliases.push("not-a-verified-alias");
  const fresh = await resolveAccountIdentity(db, phone);
  assert.equal(fresh.account.money, 175);
  assert.equal(stats.graphReads, 3);
  assert.equal(stats.documentReads, 2);
  const metadata = await resolveAccountIdentity(db, phone, null, { includeAccount: false });
  assert.equal(metadata.account.history, undefined);
  assert.deepEqual(metadata.account.identityAliases, [phone]);
});

test("concurrent full-profile reads remain isolated mutable snapshots", async () => {
  const { db, phone } = trackedDb();
  const [first, second] = await Promise.all([resolveAccountIdentity(db, phone), resolveAccountIdentity(db, phone)]);
  first.account.money = 0;
  first.ids.push("untrusted");
  assert.equal(second.account.money, 100);
  assert.equal(second.ids.includes("untrusted"), false);
});

test("identity invalidation refreshes a phone-number mapping immediately", async () => {
  const { db, phone } = trackedDb();
  await resolveAccountIdentity(db, phone, null, { includeAccount: false });
  db.data.users = [{ _id: "migrated-account", phoneNumber: "263771234567", registered: true, money: 250 }];
  invalidateAccountIdentityCache(db);
  const changed = await resolveAccountIdentity(db, phone);
  assert.equal(changed.accountId, "migrated-account");
  assert.equal(changed.account.money, 250);
});

test("identity metadata still expires after two seconds", async (t) => {
  const { db, phone, stats } = trackedDb();
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  await resolveAccountIdentity(db, phone, null, { includeAccount: false });
  const reads = stats.graphReads;
  now += 2001;
  await resolveAccountIdentity(db, phone, null, { includeAccount: false });
  assert.equal(stats.graphReads, reads * 2);
});
