import test from "node:test";
import assert from "node:assert/strict";
import raidCommand from "../plugins/pokemon/raid.js";

test("raid command returns the raid URL with its share preview", async () => {
  const calls = [];
  const msg = { key: { remoteJid: "raid-test@g.us" } };
  await raidCommand.run({
    msg,
    sock: { sendMessage: async (...args) => { calls.push(args); return true; } },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "raid-test@g.us");
  assert.match(calls[0][1].text, /https:\/\/aidoru\.zone\.id\/battle\?view=raids/);
  assert.equal(calls[0][1].linkPreview["canonical-url"], "https://aidoru.zone.id/battle?view=raids");
  assert.ok(Buffer.isBuffer(calls[0][1].linkPreview.jpegThumbnail));
});
