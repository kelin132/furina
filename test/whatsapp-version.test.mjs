import test from "node:test";
import assert from "node:assert/strict";
import { resolveWhatsAppVersion } from "../lib/whatsappVersion.mjs";

test("prefers the current live WhatsApp Web version", async () => {
  let repositoryCalls = 0;
  const selected = await resolveWhatsAppVersion({
    fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1056643362], isLatest: true }),
    fetchLatestBaileysVersion: async () => { repositoryCalls += 1; return { version: [2, 3000, 1056491763], isLatest: true }; },
    onLog: () => {},
  });
  assert.deepEqual(selected, [2, 3000, 1056643362]);
  assert.equal(repositoryCalls, 0);
});

test("uses the Baileys repository version when live WhatsApp lookup is not current", async () => {
  const selected = await resolveWhatsAppVersion({
    fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1043857760], isLatest: false }),
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1056491763], isLatest: true }),
    onLog: () => {},
  });
  assert.deepEqual(selected, [2, 3000, 1056491763]);
});

test("uses the configured fallback if both version sources are unavailable", async () => {
  const selected = await resolveWhatsAppVersion({
    fetchLatestWaWebVersion: async () => { throw new Error("offline"); },
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1056491763], isLatest: false }),
    onLog: () => {},
  });
  assert.deepEqual(selected, [2, 3000, 1015901307]);
});

test("times out a stalled live lookup and proceeds to the repository source", async () => {
  const selected = await resolveWhatsAppVersion({
    fetchLatestWaWebVersion: () => new Promise(() => {}),
    fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1056491763], isLatest: true }),
    timeoutMs: 10,
    onLog: () => {},
  });
  assert.deepEqual(selected, [2, 3000, 1056491763]);
});
