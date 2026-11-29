import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerHooks } from "node:module";

const cwd = process.cwd();
const temporary = await mkdtemp(join(tmpdir(), "aidoru-staff-"));
process.chdir(temporary);
const account = { _id: "15550001111@s.whatsapp.net", phoneNumber: "15550001111", registered: true, staffLevel: 2 };
globalThis.staffFixture = account;
globalThis.staffFixtureDb = { collection: () => ({
  findOne: async () => ({ ...account }),
  updateOne: async (_query, update) => { Object.assign(account, update.$set); return { matchedCount: 1 }; },
}) };
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/lib/mongo.mjs")) return { format: "module", shortCircuit: true,
      source: "export const getDb = () => globalThis.staffFixtureDb;" };
    if (url.endsWith("/lib/identity.mjs")) return { format: "module", shortCircuit: true, source: `
      export const findUserByIdentity = async () => globalThis.staffFixture;
      export const normalizeJid = value => String(value);
      export const phoneIdentityFields = () => ({});
      export const whatsappIdentityVariants = value => [String(value)];
      export const resolveLidToJid = async value => value;
    ` };
    return nextLoad(url, context);
  },
});

test("demotion clears the local moderator file and prevents stale-file restoration", async () => {
  const permissions = await import("../lib/permissions.mjs");
  const economy = await import("../plugins/economy/database.js");
  try {
    permissions.saveModsData([{ num: account.phoneNumber, name: "Old moderator" }, { num: "15559998888" }]);
    assert.equal((await permissions.getPermissions(account._id)).isMod, true);
    assert.equal(await economy.removeStaffLevel(account._id), true);
    assert.ok(account.staffRoleRevokedAt);
    assert.deepEqual(permissions.getMods(), ["15559998888"]);
    assert.equal((await permissions.getPermissions(account._id)).isMod, false);
    permissions.saveModsData([{ num: account.phoneNumber, name: "Stale replica" }]);
    permissions.invalidatePermissionCache(account._id);
    const result = await permissions.getPermissions(account._id);
    assert.equal(result.isMod, false);
    assert.equal(result.isStaff, false);
    assert.equal(result.staffImmunity, false);
  } finally {
    process.chdir(cwd);
    await rm(temporary, { recursive: true, force: true });
    delete globalThis.staffFixture;
    delete globalThis.staffFixtureDb;
  }
});
