import { getDb } from "./mongo.mjs";
import { activeSuspension, recordAbuseEvent } from "./abuseCore.mjs";
import { resolveAccountIdentity } from "./accountIdentity.mjs";

export async function canonicalModerationUser(identity, options = {}) {
  const { findUserByIdentity } = await import("./identity.mjs");
  const user = await findUserByIdentity(identity, options);
  return { accountId: String(user?._id || identity), user };
}

export async function getUserSuspension(identity) {
  const { normalizeJid } = await import("./identity.mjs");
  const { accountId } = await resolveAccountIdentity(getDb(), normalizeJid(identity), null, { includeAccount: false });
  // Cache only identity metadata. Always read current suspension state.
  return activeSuspension(getDb(), accountId);
}

/** Called only AFTER a successful persisted game action. No raw message content. */
export async function monitorAction(event) {
  if (!event.eventKey) return;
  try {
    const actor = await canonicalModerationUser(event.actorId, { projection: { _id: 1, createdAt: 1, registeredAt: 1 } });
    const peer = event.peerId ? await canonicalModerationUser(event.peerId, { projection: { _id: 1 } }) : null;
    await recordAbuseEvent(getDb(), { ...event, source: "whatsapp-bot",
      actorId: actor.accountId, peerId: peer?.accountId,
      actorCreatedAt: actor.user?.createdAt || actor.user?.registeredAt || null });
  } catch {
    console.warn("[moderation] A game event could not be recorded.");
  }
}
