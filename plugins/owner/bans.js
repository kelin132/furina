/** Private, configured-owner-only inspection of existing moderation records. */
import { getDb } from "../../lib/mongo.mjs";

const clean = (value, max = 130) => String(value ?? "").replace(/[\r\n]+/g, " ").replace(/@/g, "＠").slice(0, max);

export default {
  name: "bans",
  description: "Privately inspect account ban reasons",
  category: "owner",
  usage: ".bans [page|flags|show <account>|suspend <account> <reason>|restore <account>|dismiss <flag-id>]",
  isOwner: true,
  strictOwner: true,
  hidden: true,
  async run({ sock, msg, args = [], sender, isActualOwner, discord }) {
    const jid = msg.key.remoteJid;
    if (!isActualOwner) return sock.sendMessage(jid, { text: "❌ Only the configured owner can inspect bans." }, { quoted: msg });
    if (jid.endsWith("@g.us") || msg.discordGuildId || discord?.message?.guildId) {
      return sock.sendMessage(jid, { text: "🔒 Use `.bans` in a private message to protect account details." }, { quoted: msg });
    }
    if (["flags", "show", "suspend", "restore", "dismiss", "active"].includes(args[0])) {
      const { ownerAbuseCommand } = await import("../../lib/ownerAbuseCommand.mjs");
      return ownerAbuseCommand({ sock, msg, args, sender, isActualOwner, discord });
    }
    const page = Math.max(1, Math.min(10000, Number.parseInt(args[0], 10) || 1));
    const records = await getDb().collection("users").find(
      { $or: [{ banned: true }, { websiteBanned: true }] },
      { projection: { _id: 1, name: 1, banned: 1, bannedReason: 1, bannedBy: 1, bannedAt: 1,
        websiteBanned: 1, websiteBanReason: 1, websiteBannedAt: 1 } },
    ).sort({ bannedAt: -1, _id: 1 }).skip((page - 1) * 4).limit(5).toArray();
    const text = records.slice(0, 4).map((record) => [
      `${clean(record.name || "Account", 40)} — ${clean(record._id, 70)}`,
      record.banned ? `Bot: ${clean(record.bannedReason || "No reason recorded")}` : "",
      record.websiteBanned ? `Website: ${clean(record.websiteBanReason || "No reason recorded")}` : "",
      `Recorded: ${clean(record.bannedAt || record.websiteBannedAt || "unknown", 50)}`,
    ].filter(Boolean).join("\n")).join("\n\n");
    return sock.sendMessage(jid, {
      text: `🔒 BAN RECORDS — page ${page}\n\n${text || "No bans on this page."}${records.length > 4 ? `\n\nNext: .bans ${page + 1}` : ""}\n\n.bans active — temporary suspensions\n.bans flags — abuse evidence`,
    }, { quoted: msg });
  },
};
