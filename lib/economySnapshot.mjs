import { createHash } from "node:crypto";

// Per-returned-object fingerprints, not a user cache. Wallet reads remain live;
// discarded command objects (and their snapshots) can be garbage-collected.
const snapshots = new WeakMap();
function fingerprint(value) {
  if (value === null || typeof value !== "object") return value;
  try { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
  catch { return Symbol("uncomparable"); }
}
export function rememberEconomySnapshot(result, original = result) {
  snapshots.set(result, new Map(Object.entries(original)
    .filter(([key]) => key !== "_snap" && key !== "_id")
    .map(([key, value]) => [key, fingerprint(value)])));
  return result;
}
export function economyFieldChanged(result, key, value) {
  const previous = snapshots.get(result);
  return !previous?.has(key) || !Object.is(previous.get(key), fingerprint(value));
}
