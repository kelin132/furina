import { getDb } from "./mongo.mjs";
import { activeSuspension, recordAbuseEvent } from "./abuseCore.mjs";

export async function canonicalModerationUser(identity) {
  const { findUserByIdentity } = await import("./identity.mjs");
  const user = await findUserByIdentity(identity);
  return { accountId: String(user?._id || identity), user };
}

export async function getUserSuspension(identity) {
  const { accountId } = await canonicalModerationUser(identity);
  return activeSuspension(getDb(), accountId);
}

/** Called only AFTER a successful persisted game action. No raw message content. */
export async function monitorAction(event) {
  if (!event.eventKey) return;
  try {
    const actor = await canonicalModerationUser(event.actorId);
    const peer = event.peerId ? await canonicalModerationUser(event.peerId) : null;
    await recordAbuseEvent(getDb(), { ...event, source: "whatsapp-bot",
      actorId: actor.accountId, peerId: peer?.accountId,
      actorCreatedAt: actor.user?.createdAt || actor.user?.registeredAt || null });
  } catch {
    console.warn("[moderation] A game event could not be recorded.");
  }
}
