import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { ObjectId } from "mongodb";
import { createMemoryDb } from "./support/memoryMongo.mjs";

registerHooks({ resolve(specifier, context, next) {
  if (specifier.endsWith("/mongo.mjs")) return { shortCircuit: true, url: "data:text/javascript,export const getDb=()=>globalThis.responseDb;" };
  if (specifier.endsWith("/pokemon/canvas.mjs")) return { shortCircuit: true, url: "data:text/javascript,export const generateBattleScene=async()=>{globalThis.sceneRenders++;return Buffer.from('scene')};export const generateBattleResult=generateBattleScene;" };
  if (specifier === "ffmpeg-static") return { shortCircuit: true, url: "data:text/javascript,export default '/missing-fixture-ffmpeg';" };
  return next(specifier, context);
} });
const phone = "15550001111@s.whatsapp.net", chat = "fixture@g.us";
const pokeId = new ObjectId("000000000000000000000025");
let writes, profileReads;
beforeEach(() => {
  globalThis.responseDb = createMemoryDb({
    users: [{ _id: phone, registered: true, money: 100, bank: 0,
      inventory: Array.from({ length: 3000 }, (_, i) => `item-${i}`), history: ["history".repeat(30000)] }],
    pokemon_trainers: [{ _id: phone, jid: phone, username: "Trainer", party: [String(pokeId)],
      inventory: { xattack: 2, potion: 2, revive: 1 } }],
    pokemon_owned: [{ _id: pokeId, ownerJid: phone, name: "charmander", displayName: "Charmander",
      inParty: true, attack: 20, defense: 20, hp: 500, maxHp: 500, level: 20,
      types: ["fire"], moves: [{ name: "Ember", type: "fire", power: 40, accuracy: 100 }] }],
  });
  writes = []; profileReads = 0; globalThis.sceneRenders = 0;
  const collection = responseDb.collection.bind(responseDb);
  responseDb.collection = name => {
    const col = collection(name);
    return { ...col,
      async findOne(q, o) { if (name === "users" && !o?.projection) profileReads++; return col.findOne(q, o); },
      async updateOne(q, update, o) { if (name === "users") writes.push(update); return col.updateOne(q, update, o); },
    };
  };
  endBattle(chat);
});
const { getUser, saveUser, getWalletUser } = await import("../plugins/economy/database.js");
const { prepareBattleItem, loadPreparedBattleItems } = await import("../lib/pokemon/preparedItems.mjs");
const { startWildBattle, startPvPBattle, getBattle, endBattle } = await import("../lib/pokemon/battleState.mjs");
const { resolveAndMigrateIdentity, waitForIdentityLearning, findUserByIdentity } = await import("../lib/identity.mjs");
const { default: battleCommand } = await import("../plugins/pokemon/battle.js");
const { default: itemCommand } = await import("../plugins/pokemon/item.js");
const { sendCardMedia } = await import("../lib/cardApi.mjs");
const { getOriginalImageMessage } = await import("../lib/pokemon/api.mjs");
const { calcDamage } = await import("../lib/pokemon/gameLogic.mjs");
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
function context(args) {
  const messages = [];
  return { sender: phone, args, msg: { key: { remoteJid: chat }, pushName: "Trainer" },
    sock: { async sendMessage(_chat, payload) { messages.push(payload); return {}; } }, messages };
}

test("saving a large profile does not reload it or rewrite unchanged history/inventory/roles", async () => {
  const user = await getUser(phone), reads = profileReads;
  writes.length = 0;
  responseDb.data.users[0].banned = true;
  responseDb.data.users[0].staffLevel = 3;
  user.money += 25;
  await saveUser(phone, user);
  assert.equal(profileReads, reads, "a save should resolve the account ID without loading its profile again");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].$set?.history, undefined);
  assert.equal(writes[0].$set?.inventory, undefined);
  assert.ok(JSON.stringify(writes[0]).length < 5000);
  assert.equal(responseDb.data.users[0].money, 125);
  assert.equal(responseDb.data.users[0].banned, true);
  assert.equal(responseDb.data.users[0].staffLevel, 3);
});

test("wallet reads exclude large profile fields and return current balances without a full-profile fetch", async () => {
  const first = await getWalletUser(phone);
  assert.equal(first.money, 100);
  assert.equal(first.history, undefined);
  assert.equal(first.inventory, undefined);
  assert.equal(profileReads, 0);
  responseDb.data.users[0].money = 777;
  assert.equal((await getWalletUser(phone)).money, 777);
});

test("nested inventory edits are saved, including reverting a previous edit", async () => {
  const user = await getUser(phone), count = user.inventory.length;
  user.inventory.push("new-item"); await saveUser(phone, user);
  assert.equal(responseDb.data.users[0].inventory.length, count + 1);
  user.inventory.pop(); await saveUser(phone, user);
  assert.equal(responseDb.data.users[0].inventory.length, count);
  responseDb.data.users[0].money = 999;
  assert.equal((await getUser(phone)).money, 999, "wallet reads must stay fresh");
});

test("prepared boosts spend once, survive command objects and never change permanent stats", async () => {
  const trainer = responseDb.data.pokemon_trainers[0], pokemon = responseDb.data.pokemon_owned[0];
  const results = await Promise.all([prepareBattleItem(trainer, pokemon, "xattack"), prepareBattleItem(trainer, pokemon, "xattack")]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(trainer.inventory.xattack, 1);
  assert.equal(pokemon.attack, 20);
  const boosted = await loadPreparedBattleItems(phone, { ...pokemon });
  assert.equal(boosted.attack, 30);
  assert.equal((await loadPreparedBattleItems(phone, boosted)).attack, 30);
  assert.equal((await loadPreparedBattleItems(phone, { ...pokemon })).attack, 20);
});

test("legacy WhatsApp repairs cannot stall routing after the verified identity anchor is persisted", async () => {
  const lid = "99900112233@lid";
  responseDb.data.users.push({ _id: lid, websiteId: "fixture-website", registered: true, money: 7777 });
  let release, began;
  const blocked = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { began = resolve; });
  const collection = responseDb.collection.bind(responseDb);
  responseDb.collection = name => {
    const col = collection(name);
    if (name !== "mn_users") return col;
    return { ...col, async updateMany(query, update) { began(); await blocked; return col.updateMany(query, update); } };
  };
  let routed = false;
  const routing = resolveAndMigrateIdentity(lid, { signalRepository: { lidMapping: { getPNForLID: async () => phone } } }, chat)
    .then(value => { routed = true; return value; });
  try {
    await started;
    await new Promise(setImmediate);
    assert.equal(routed, true, "optional collection repairs must not block command routing");
    assert.equal(await routing, phone);
    assert.equal((await findUserByIdentity(phone)).money, 7777, "the verified legacy wallet must already be accessible");
  } finally { release(); await routing; await waitForIdentityLearning(); }
});

test("outside-battle items prepare boosts and heal, without wasting items on full HP", async () => {
  let ctx = context(["use", "xattack", "charmander"]);
  await itemCommand.run(ctx);
  assert.match(ctx.messages.at(-1).text, /prepared/);
  responseDb.data.pokemon_owned[0].hp = 300;
  ctx = context(["use", "potion", "charmander"]); await itemCommand.run(ctx);
  assert.equal(responseDb.data.pokemon_owned[0].hp, 320);
  responseDb.data.pokemon_owned[0].hp = 500;
  await itemCommand.run(context(["use", "potion", "charmander"]));
  assert.equal(responseDb.data.pokemon_trainers[0].inventory.potion, 1);
});

test("outside-battle items cannot bypass an active website battle", async () => {
  responseDb.data.web_battle_rooms = [{ status: "active", challenger: { id: phone }, lastActionAt: new Date() }];
  const ctx = context(["use", "xattack", "charmander"]); await itemCommand.run(ctx);
  assert.match(ctx.messages.at(-1).text, /active battle/);
  assert.equal(responseDb.data.pokemon_trainers[0].inventory.xattack, 2);
});

test("battle turns send text, STAB and damage without rendering images or channel promos", { timeout: 2500 }, async t => {
  t.mock.method(Math, "random", () => .5);
  startWildBattle(chat, { jid: phone, username: "Trainer", pokemon: responseDb.data.pokemon_owned[0] },
    { name: "bulbasaur", displayName: "Bulbasaur", types: ["grass"], level: 20, hp: 500, maxHp: 500, attack: 20, defense: 20,
      moves: [{ name: "Tackle", type: "normal", power: 20, accuracy: 100 }] });
  const ctx = context(["fight", "1"]); await battleCommand.run(ctx);
  assert.equal(sceneRenders, 0);
  assert.ok(ctx.messages.some(m => /STAB Bonus/.test(m.text || "")));
  assert.ok(ctx.messages.some(m => /dealt.*damage/.test(m.text || "")));
  assert.ok(ctx.messages.every(m => !m.image && !m.video && !m.contextInfo));
});

test("in-battle boost use consumes one item and advances the PvP turn, without permanent stat changes", async () => {
  startPvPBattle(chat, { jid: phone, username: "Trainer", pokemon: responseDb.data.pokemon_owned[0] },
    { jid: "15550002222@s.whatsapp.net", username: "Opponent", pokemon: { name: "Squirtle", hp: 500, maxHp: 500, attack: 20, defense: 20 } });
  const ctx = context(["item", "xattack"]); await battleCommand.run(ctx);
  assert.equal(getBattle(chat).challengerPokemon.attack, 30);
  assert.equal(getBattle(chat).turn, "opponent");
  assert.equal(responseDb.data.pokemon_trainers[0].inventory.xattack, 1);
  assert.equal(responseDb.data.pokemon_owned[0].attack, 20);
  await battleCommand.run(context(["item", "xattack"]));
  assert.equal(responseDb.data.pokemon_trainers[0].inventory.xattack, 1, "out-of-turn retries must not spend an item");
});

test("a successful prepared boost is retained when loading the other trainer temporarily fails", async t => {
  t.mock.method(Math, "random", () => .5);
  await prepareBattleItem(responseDb.data.pokemon_trainers[0], responseDb.data.pokemon_owned[0], "xattack");
  const other = "15550002222@s.whatsapp.net";
  startPvPBattle(chat, { jid: phone, username: "Trainer", pokemon: responseDb.data.pokemon_owned[0] },
    { jid: other, username: "Opponent", pokemon: { _id: new ObjectId(), name: "Opponent", types: ["normal"], hp: 500, maxHp: 500, attack: 20, defense: 20 } });
  const collection = responseDb.collection.bind(responseDb);
  responseDb.collection = name => {
    const col = collection(name);
    if (name !== "pokemon_trainers") return col;
    return { ...col, async findOneAndUpdate(query, update, options) {
      if (JSON.stringify(query).includes(other)) throw new Error("fixture preparation failure");
      return col.findOneAndUpdate(query, update, options);
    } };
  };
  await assert.rejects(battleCommand.run(context(["fight", "1"])), /fixture preparation failure/);
  assert.equal(getBattle(chat).challengerPokemon.attack, 30);
  responseDb.collection = collection;
  await battleCommand.run(context(["fight", "1"]));
  assert.equal(getBattle(chat).challengerPokemon.attack, 30);
  assert.equal(responseDb.data.pokemon_trainers[0].inventory.xattack, 1);
});

test("type immunities really deal zero damage", () => {
  assert.equal(calcDamage({ level: 20, attack: 20, types: ["psychic"] }, { defense: 20, types: ["dark"] },
    { type: "psychic", power: 100 }), 0);
});

test("card delivery uploads a working thumbnail when the primary image is dead", async t => {
  t.mock.method(globalThis, "fetch", async url => String(url).includes("dead")
    ? new Response("", { status: 404 }) : new Response(png, { headers: { "content-type": "image/png" } }));
  const ctx = context([]);
  await sendCardMedia(ctx.sock, chat, { media: "https://images.example/dead.png", thumbnail: "https://images.example/working.png" }, "Card caption");
  assert.deepEqual(ctx.messages[0].image, png);
  assert.equal(ctx.messages[0].caption, "Card caption");
});

test("artwork fallback never returns a local or remote pixel sprite", async t => {
  const urls = [];
  t.mock.method(globalThis, "fetch", async url => {
    urls.push(String(url));
    return String(url).includes("raw.githubusercontent.com")
      ? new Response("", { status: 404 }) : new Response(png, { headers: { "content-type": "image/png" } });
  });
  const result = await getOriginalImageMessage({ pokedexId: 698, imageLocalPath: "/not-an-artwork-sprite.png" });
  assert.deepEqual(result.image, png);
  assert.ok(urls.every(url => url.includes("/other/official-artwork/") || url.includes("/other/home/")));
  assert.equal(urls.length, 2);
});
