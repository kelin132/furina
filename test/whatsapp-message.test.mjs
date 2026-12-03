import test from "node:test";
import assert from "node:assert/strict";
import { getWhatsAppMessageText, normalizeWhatsAppMessage } from "../lib/whatsappMessage.mjs";

test("extracts command text from nested ephemeral and view-once messages", () => {
  const incoming = { key: { remoteJid: "group@g.us" }, message: { ephemeralMessage: { message: { viewOnceMessageV2: { message: { extendedTextMessage: { text: ".bots" } } } } } } };
  assert.equal(getWhatsAppMessageText(incoming.message), ".bots");
  const normalized = normalizeWhatsAppMessage(incoming);
  assert.notEqual(normalized, incoming);
  assert.equal(normalized.message.extendedTextMessage.text, ".bots");
});

test("extracts text and media captions from supported message types", () => {
  assert.equal(getWhatsAppMessageText({ conversation: ".help" }), ".help");
  assert.equal(getWhatsAppMessageText({ imageMessage: { caption: ".bots" } }), ".bots");
  assert.equal(getWhatsAppMessageText({ documentMessage: { caption: ".status" } }), ".status");
});

test("leaves already-normalized messages untouched", () => {
  const incoming = { key: { remoteJid: "user@s.whatsapp.net" }, message: { conversation: ".ping" } };
  assert.equal(normalizeWhatsAppMessage(incoming), incoming);
});
