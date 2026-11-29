/** Shared moderation policy. Keep identical in both bots and the website. */
import { createHash, createHmac } from "node:crypto";
export const DAY = 86400000;
export const POLICY_VERSION = 1;
const digest = value => createHash("sha256").update(String(value)).digest("hex");
const initializations = new WeakMap();

export function ensureAbuseIndexes(db) {
  if (!initializations.has(db)) {
    const pending = Promise.all([
      db.collection("abuse_events").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection("abuse_events").createIndex({ peerId: 1, at: -1 }),
      db.collection("abuse_events").createIndex({ actorId: 1, at: -1 }),
      db.collection("abuse_flags").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection("abuse_flags").createIndex({ subjects: 1, lastSeenAt: -1 }),
      db.collection("abuse_observations").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection("abuse_observations").createIndex({ kind: 1, hash: 1, expiresAt: 1 }),
      db.collection("account_suspensions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      db.collection("moderation_audit").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]).catch(error => { initializations.delete(db); throw error; });
    initializations.set(db, pending);
  }
  return initializations.get(db);
}

/** Observable behavior, never a finding that accounts belong to one person. */
export function evaluateAbuse(events, now = Date.now()) {
  const recent = events.filter(e => Number(new Date(e.at)) > now - 7 * DAY && Number(new Date(e.at)) <= now);
  const findings = [];
  for (const peer of new Set(recent.map(e => e.peerId).filter(Boolean))) {
    const gifts = recent.filter(e => e.kind === "transfer" && e.peerId === peer &&
      e.actorId !== peer && e.actorCreatedAt &&
      Number(new Date(e.actorCreatedAt)) <= Number(new Date(e.at)) &&
      Number(new Date(e.at)) - Number(new Date(e.actorCreatedAt)) <= 7 * DAY);
    const donors = [...new Set(gifts.map(e => e.actorId))];
    if (gifts.length >= 5 && donors.length >= 3) findings.push({
      rule: "new-account-funnel", subjects: [peer, ...donors].sort(),
      summary: `${gifts.length} gifts from ${donors.length} recently created accounts in seven days.`,
      evidence: gifts.map(e => e._id).slice(-20), confidence: "review-required",
    });
    const wins = recent.filter(e => e.kind === "battle" && e.actorId !== peer && e.peerId === peer);
    for (const winner of new Set(wins.map(e => e.actorId))) {
      const won = wins.filter(e => e.actorId === winner);
      const reverse = recent.filter(e => e.kind === "battle" && e.actorId === peer && e.peerId === winner);
      if (won.length >= 8 && won.length / (won.length + reverse.length) >= 0.9) findings.push({
        rule: "one-sided-battles", subjects: [winner, peer].sort(),
        summary: `${won.length} wins and ${reverse.length} losses against the same opponent in seven days.`,
        evidence: won.map(e => e._id).slice(-20), confidence: "review-required",
      });
    }
  }
  const rewards = new Set(recent.filter(e => e.kind === "reward").map(e => e.actorId));
  for (const actor of rewards) {
    const gifts = recent.filter(e => e.kind === "transfer" && e.actorId === actor);
    for (const peer of new Set(gifts.map(e => e.peerId))) {
      const sent = gifts.filter(e => e.peerId === peer);
      if (sent.length >= 5) findings.push({
        rule: "reward-transfer-pattern", subjects: [actor, peer].sort(),
        summary: `A reward-claiming account made ${sent.length} gifts to the same account in seven days.`,
        evidence: sent.map(e => e._id).slice(-20), confidence: "review-required",
      });
    }
  }
  const trades = recent.filter(e => e.kind === "trade" && e.tierGiven >= 1 && e.tierReceived >= 1 && e.tierGiven - e.tierReceived >= 3);
  for (const pair of new Set(trades.map(e => `${e.actorId}|${e.peerId}`))) {
    const rows = trades.filter(e => `${e.actorId}|${e.peerId}` === pair);
    if (rows.length >= 3) findings.push({ rule: "repeated-tier-imbalanced-trades",
      subjects: [rows[0].actorId, rows[0].peerId].sort(),
      summary: `${rows.length} trades between the same accounts had a card-tier gap of at least three. Tier is not market value.`,
      evidence: rows.map(e => e._id).slice(-20), confidence: "review-required" });
  }
  return findings;
}

export async function recordAbuseEvent(db, event, now = Date.now()) {
  if (!["transfer", "reward", "battle", "trade"].includes(event.kind) ||
      !event.actorId || !event.eventKey || event.actorId === event.peerId) return;
  await ensureAbuseIndexes(db);
  const record = {
    _id: digest(`${event.source}:${event.eventKey}:${event.kind}:${event.actorId}:${event.peerId || ""}`),
    actorId: String(event.actorId), peerId: event.peerId ? String(event.peerId) : null,
    kind: event.kind, source: String(event.source || "unknown").slice(0, 40),
    amount: Math.max(0, Number(event.amount) || 0),
    tierGiven: Math.min(10, Math.max(0, Number(event.tierGiven) || 0)),
    tierReceived: Math.min(10, Math.max(0, Number(event.tierReceived) || 0)),
    asset: String(event.asset || "").slice(0, 80),
    actorCreatedAt: event.actorCreatedAt ? new Date(event.actorCreatedAt) : null,
    at: new Date(now), expiresAt: new Date(now + 7 * DAY),
  };
  await db.collection("abuse_events").updateOne({ _id: record._id }, { $setOnInsert: record }, { upsert: true });
  const identities = [record.actorId, record.peerId].filter(Boolean);
  const events = await db.collection("abuse_events").find({
    at: { $gt: new Date(now - 7 * DAY) },
    $or: [{ actorId: { $in: identities } }, { peerId: { $in: identities } }],
  }).sort({ at: -1 }).limit(300).toArray();
  for (const finding of evaluateAbuse(events, now)) {
    const _id = digest(`${finding.rule}:${finding.subjects.join("|")}:${Math.floor(now / (7 * DAY))}`).slice(0, 20);
    await db.collection("abuse_flags").updateOne({ _id }, {
      $set: { ...finding, lastSeenAt: new Date(now), expiresAt: new Date(now + 30 * DAY) },
      $setOnInsert: { createdAt: new Date(now), status: "open", policyVersion: POLICY_VERSION },
    }, { upsert: true });
  }
}

export function protectedSignal(secret, kind, value, now = Date.now()) {
  return createHmac("sha256", secret).update(`aidoru-abuse-v1:${kind}:${Math.floor(now / DAY)}:${value}`).digest("hex");
}

export async function recordObservation(db, { accountId, kind, hash }, now = Date.now()) {
  if (!["browser", "network"].includes(kind) || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid protected signal");
  await ensureAbuseIndexes(db);
  await db.collection("abuse_observations").updateOne(
    { _id: digest(`${accountId}:${kind}:${hash}`) },
    { $setOnInsert: { accountId, kind, hash, at: new Date(now), expiresAt: new Date(now + 7 * DAY) } },
    { upsert: true },
  );
}

export async function activeSuspension(db, accountId, now = Date.now()) {
  return db.collection("account_suspensions").findOne({
    _id: String(accountId), status: "active", endsAt: { $gt: new Date(now) },
  });
}

export async function reviewAccount(db, accountId, now = Date.now()) {
  const flags = await db.collection("abuse_flags").find({ subjects: { $in: [accountId] }, expiresAt: { $gt: new Date(now) } }).limit(20).toArray();
  const own = await db.collection("abuse_observations").find({ accountId, expiresAt: { $gt: new Date(now) } }).limit(20).toArray();
  const matches = own.length ? await db.collection("abuse_observations").find({
    accountId: { $ne: accountId }, expiresAt: { $gt: new Date(now) },
    $or: own.map(o => ({ kind: o.kind, hash: o.hash })),
  }).limit(30).toArray() : [];
  return { flags, sharedSignals: matches.map(m => ({ accountId: m.accountId, kind: m.kind, at: m.at })),
    suspension: await activeSuspension(db, accountId, now) };
}

export async function suspendAccount(db, accountId, ownerId, reason, now = Date.now()) {
  if (String(reason || "").trim().length < 8) throw new Error("Give a specific reason of at least eight characters.");
  await ensureAbuseIndexes(db);
  const suspension = { _id: String(accountId), accountId: String(accountId), status: "active",
    reason: String(reason).trim().slice(0, 500), ownerId: String(ownerId),
    startedAt: new Date(now), endsAt: new Date(now + 3 * DAY), expiresAt: new Date(now + 93 * DAY) };
  const { _id, ...fields } = suspension;
  await db.collection("moderation_audit").insertOne({ action: "suspend-requested", ...fields, at: new Date(now) });
  await db.collection("account_suspensions").updateOne({ _id }, { $set: fields }, { upsert: true });
  return suspension;
}

export async function restoreAccount(db, accountId, ownerId, now = Date.now()) {
  await ensureAbuseIndexes(db);
  await db.collection("moderation_audit").insertOne({ action: "restore", accountId, ownerId, at: new Date(now), expiresAt: new Date(now + 90 * DAY) });
  await db.collection("account_suspensions").updateOne({ _id: String(accountId), status: "active" }, {
    $set: { status: "restored", restoredAt: new Date(now), restoredBy: String(ownerId) },
  });
}
