import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/lib/mongo.mjs")) return { format: "module", shortCircuit: true, source: `
      export const getDb = () => {
        if (globalThis.bansFixture) return globalThis.bansFixture;
        throw new Error("No database access expected");
      };
    ` };
    return nextLoad(url, context);
  },
});
const { default: command } = await import("../plugins/owner/bans.js");
test("ban records cannot be accessed by staff or posted in a group", async () => {
  const sent = [];
  const sock = { sendMessage: async (_jid, body) => sent.push(body.text) };
  await command.run({ sock, msg: { key: { remoteJid: "private" } }, isActualOwner: false });
  await command.run({ sock, msg: { key: { remoteJid: "group@g.us" } }, isActualOwner: true });
  assert.match(sent[0], /Only the configured owner/);
  assert.match(sent[1], /private message/);
  assert.equal(command.strictOwner, true);
});

test("the owner sees recorded reasons in private without changing any bans", async () => {
  const cursor = { sort() { return this; }, skip() { return this; }, limit() { return this; },
    async toArray() { return [{ _id: "fixture-account", name: "Trainer", banned: true, bannedReason: "Repeated exploit abuse", bannedAt: "2026-11-29" }]; } };
  globalThis.bansFixture = { collection: () => ({ find: () => cursor }) };
  try {
    let result;
    await command.run({ sock: { sendMessage: async (_jid, body) => { result = body.text; } },
      msg: { key: { remoteJid: "private" } }, isActualOwner: true });
    assert.match(result, /Repeated exploit abuse/);
    assert.match(result, /fixture-account/);
  } finally { delete globalThis.bansFixture; }
});

test("new review and suspension tools remain owner-only and private", async () => {
  const sent = [];
  const sock = { sendMessage: async (_jid, body) => sent.push(body.text) };
  for (const action of ["flags", "show", "suspend", "restore", "dismiss", "active"]) {
    await command.run({ sock, msg: { key: { remoteJid: "private" } }, args: [action, "fixture"], isActualOwner: false });
    await command.run({ sock, msg: { key: { remoteJid: "group@g.us" } }, args: [action, "fixture"], isActualOwner: true });
  }
  assert.equal(sent.length, 12);
  assert.ok(sent.every(text => /configured owner|private message/.test(text)));
});
