import { createHash } from "node:crypto";
import { getDb } from "../mongo.mjs";
import { trainerIdentityQuery } from "../collectionIdentity.mjs";
import { applyBattleItem, BATTLE_ITEM_EFFECTS } from "./battleItems.mjs";

const slot = pokemon => createHash("sha256").update(String(pokemon._id)).digest("hex");
export async function prepareBattleItem(trainer, pokemon, itemKey) {
  if (!pokemon?._id || !BATTLE_ITEM_EFFECTS[itemKey]) return false;
  const field = `preparedBattleBoosts.${slot(pokemon)}.${itemKey}`;
  // Spend and prepare in ONE atomic trainer write. Retries cannot spend twice,
  // and the boost survives bot restarts without modifying permanent stats.
  const result = await getDb().collection("pokemon_trainers").updateOne({
    _id: trainer._id, [`inventory.${itemKey}`]: { $gte: 1 }, [field]: { $exists: false },
  }, { $inc: { [`inventory.${itemKey}`]: -1 }, $set: { [field]: true } });
  return result.modifiedCount === 1;
}
export async function loadPreparedBattleItems(owner, pokemon) {
  if (!owner || !pokemon?._id || pokemon.preparedItemsLoaded) return pokemon;
  const key = slot(pokemon), field = `preparedBattleBoosts.${key}`;
  const snapshot = await getDb().collection("pokemon_trainers").findOneAndUpdate({
    $and: [await trainerIdentityQuery(owner), { [field]: { $exists: true } }],
  }, { $unset: { [field]: "" } }, { returnDocument: "before", includeResultMetadata: false, projection: { [field]: 1 } });
  const queued = snapshot?.preparedBattleBoosts?.[key] || {};
  let result = { ...pokemon, preparedItemsLoaded: true };
  for (const itemKey of Object.keys(queued)) {
    const effect = queued[itemKey] && applyBattleItem(result, itemKey);
    if (effect?.ok) result = effect.pokemon;
  }
  return result;
}
