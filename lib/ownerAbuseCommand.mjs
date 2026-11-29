import { getDb } from "./mongo.mjs";
import { canonicalModerationUser } from "./abuseMonitor.mjs";
import { getPermissions } from "./permissions.mjs";
import { ensureAbuseIndexes, reviewAccount, suspendAccount, restoreAccount } from "./abuseCore.mjs";
const clean = value => String(value ?? "").replace(/@/g, "＠").replace(/[\r\n]+/g, " ").slice(0, 500);
export async function ownerAbuseCommand({ sock, msg, args, sender, isActualOwner, discord }) {
  const jid = msg.key.remoteJid;
  if (!isActualOwner || jid.endsWith("@g.us") || discord?.message?.guildId || msg.discordGuildId) throw new Error("Private configured-owner access required.");
  const send = async text => {
    for (let start = 0; start < text.length; start += 1700) await sock.sendMessage(jid, { text: text.slice(start, start + 1700) }, { quoted: msg });
  };
  const db = getDb(), action = args[0];
  if (action === "active") {
    const page = Math.max(1, Math.min(10000, parseInt(args[1], 10) || 1));
    const rows = await db.collection("account_suspensions").find({ status: "active", endsAt: { $gt: new Date() } })
      .sort({ endsAt: 1 }).skip((page - 1) * 5).limit(5).toArray();
    return send(`ACTIVE TEMPORARY SUSPENSIONS — page ${page}\n\n${rows.map(r => `${clean(r.accountId)}\n${clean(r.reason)}\nEnds ${new Date(r.endsAt).toISOString()}`).join("\n\n") || "None on this page."}\n\n.bans active ${page + 1}`);
  }
  if (action === "flags") {
    await ensureAbuseIndexes(db);
    const page = Math.max(1, Math.min(10000, parseInt(args[1], 10) || 1));
    const rows = await db.collection("abuse_flags").find({ status: "open", expiresAt: { $gt: new Date() } })
      .sort({ lastSeenAt: -1 }).skip((page - 1) * 5).limit(5).toArray();
    return send(`ABUSE REVIEW — page ${page}\nSignals are not proof of alt accounts. No automatic bans.\n\n${rows.map(f => `${f._id}: ${f.rule}\n${clean(f.summary)}\nAccounts: ${f.subjects.map(clean).join(", ")}`).join("\n\n") || "No open flags."}\n\n.bans show <account>\n.bans flags ${page + 1}\n.bans dismiss <flag-id>`);
  }
  if (action === "dismiss") {
    if (!/^[a-f0-9]{20}$/.test(args[1] || "")) return send("Usage: .bans dismiss <flag-id>");
    await ensureAbuseIndexes(db);
    await db.collection("moderation_audit").insertOne({ action: "dismiss-flag", caseId: args[1], ownerId: sender, at: new Date(), expiresAt: new Date(Date.now() + 90 * 86400000) });
    const result = await db.collection("abuse_flags").updateOne({ _id: args[1] }, { $set: { status: "dismissed", reviewedBy: sender, reviewedAt: new Date() } });
    return send(result.matchedCount ? "Flag dismissed. No account was banned." : "Flag not found.");
  }
  const identity = /^\d{7,16}$/.test(args[1] || "") ? `${args[1]}@s.whatsapp.net` : args[1];
  if (!identity) return send("Use .bans show <account>, .bans suspend <account> <specific reason>, or .bans restore <account>.");
  const target = await canonicalModerationUser(identity);
  if (!target.user) return send("No registered account matched. Use its full account ID or WhatsApp number.");
  if (action === "show") {
    const review = await reviewAccount(db, target.accountId);
    const evidenceIds = review.flags.flatMap(f => f.evidence);
    const events = evidenceIds.length ? await db.collection("abuse_events").find({ _id: { $in: evidenceIds }, expiresAt: { $gt: new Date() } }).limit(10).toArray() : [];
    return send(`ACCOUNT REVIEW: ${clean(target.accountId)}\nVerified linked platform IDs resolve to this account; that alone is normal.\n${review.suspension ? `Suspended until ${new Date(review.suspension.endsAt).toISOString()}: ${clean(review.suspension.reason)}` : "No active temporary suspension."}\n\n${review.flags.map(f => `${f._id} [${f.status}] ${clean(f.summary)}`).join("\n") || "No behavioral flags."}\n\nRecent persisted evidence:\n${events.map(e => `${new Date(e.at).toISOString()} ${e.kind}: ${clean(e.actorId)} → ${clean(e.peerId)} ${clean(e.asset)} ${e.amount}`).join("\n") || "No retained events (events expire after seven days)."}\n\nShared consenting-browser/network signals (NOT proof):\n${review.sharedSignals.map(m => `${m.kind}: ${clean(m.accountId)} at ${new Date(m.at).toISOString()}`).join("\n") || "None."}\n\nSuspend only after reviewing: .bans suspend ${target.accountId} <reason>`);
  }
  if (action === "suspend") {
    const perms = await getPermissions(target.accountId);
    if (perms.moderationStatusAvailable === false) return send("Could not verify account roles. No suspension was applied.");
    if (perms.isOwner || String(sender) === target.accountId) return send("The configured owner cannot be suspended.");
    const suspension = await suspendAccount(db, target.accountId, sender, args.slice(2).join(" "));
    return send(`Three-day suspension applied to ${clean(target.accountId)}.\nReason: ${clean(suspension.reason)}\nEnds: ${new Date(suspension.endsAt).toISOString()}\nThis does not create or remove a permanent ban.`);
  }
  if (action === "restore") {
    await restoreAccount(db, target.accountId, sender);
    return send("Temporary suspension lifted. Existing permanent bans were not changed.");
  }
}
