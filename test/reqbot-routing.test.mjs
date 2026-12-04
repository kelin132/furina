import test from "node:test";
import assert from "node:assert/strict";
import reqbot from "../plugins/utilities/reqbot.js";
import {
  formatReqbotRequest,
  isBotAdminInGroup,
  REQBOT_NOTIFY_INVITE_CODE,
} from "../lib/reqbotRelay.mjs";

test("website requests route into the newly configured request group", () => {
  assert.equal(REQBOT_NOTIFY_INVITE_CODE, "IKmXYlquumT5kY23IhKuAq");
});

test("only identifies the connected bot as eligible when it is an admin", () => {
  const sock = { user: { id: "15551234567:3@s.whatsapp.net" } };
  const metadata = {
    participants: [
      { id: "15551234567@s.whatsapp.net", admin: "admin" },
      { id: "15559876543@s.whatsapp.net", admin: "superadmin" },
    ],
  };

  assert.equal(isBotAdminInGroup(sock, metadata), true);
  assert.equal(isBotAdminInGroup(
    { user: { id: "15550001111@s.whatsapp.net" } },
    metadata,
  ), false);
  assert.equal(isBotAdminInGroup(sock, {
    participants: [{ id: "15551234567@s.whatsapp.net", admin: null }],
  }), false);
});

test("formats the queued request with its target link and source bot/chat", () => {
  const message = formatReqbotRequest({
    sender: "15551234567@s.whatsapp.net",
    groupLink: "https://chat.whatsapp.com/InviteCode",
    sourceChatJid: "123456789@g.us",
    sourceBotName: "Kelin Main",
    createdAt: new Date("2026-10-12T12:00:00.000Z"),
  });

  assert.match(message, /https:\/\/chat\.whatsapp\.com\/InviteCode/);
  assert.match(message, /15551234567/);
  assert.match(message, /Kelin Main/);
  assert.match(message, /123456789@g\.us/);
});

test("formats website-originated requests with the AIDORU account name", () => {
  const message = formatReqbotRequest({
    sender: "discord:123456789012345678",
    requesterName: "AIDORU Player",
    groupLink: "https://chat.whatsapp.com/InviteCode",
    sourceChatJid: "AIDORU website /reqbot",
    sourceBotName: "AIDORU Website",
    createdAt: new Date("2026-10-20T12:00:00.000Z"),
  });

  assert.match(message, /Name: AIDORU Player/);
  assert.match(message, /AIDORU account: discord:123456789012345678/);
  assert.match(message, /AIDORU Website/);
  assert.doesNotMatch(message, /Number: \+\s*$/m);
});


test(".reqbot sends the current official request-group invite", async () => {
  const messages = [];
  const sock = {
    async sendMessage(...args) {
      messages.push(args);
      return args;
    },
  };
  const msg = { key: { remoteJid: "test@s.whatsapp.net" } };

  await reqbot.run({ sock, msg });
  const text = messages[0][1].text;
  assert.ok(text.includes("https://chat.whatsapp.com/IKmXYlquumT5kY23IhKuAq?s=cl&p=a&iam=2"));
  assert.equal(text.includes("https://aidoru.zone.id/reqbot"), false);
  assert.match(text, /Share your group invite link in that group for review/);
});
