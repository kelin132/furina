// plugins/pokemon/giftpoke.js
// Give one of your own party Pokémon to another user

import {
  getTrainer, updateTrainer,
  addToParty, addToPC,
  removeFromParty, removeFromPC,
} from "../../lib/pokemon/players.mjs";
import { getTrainerParty, getPokemon, updatePokemon } from "../../lib/pokemon/pokemonDb.mjs";

export default {
  name: "giftpoke",
  aliases: ["givepoke", "sendpoke", "tradegive"],
  description: "Give one of your party Pokémon to another trainer",
  category: "pokemon",
  usage: ".giftpoke @user <slot> | reply to a message from the user",
  cooldown: 30,

  async run({ sock, msg, sender, args }) {
    const jid = msg.key.remoteJid;

    const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    // Also support replying to a message from the target user
    const quotedSender = msg.message?.extendedTextMessage?.contextInfo?.participant;
    const targetJid    = mentioned[0] || quotedSender;
    const slotArg      = args.find(a => /^\d+$/.test(a));

    // Show usage if missing info
    if (!targetJid || !slotArg) {
      return sock.sendMessage(jid, {
        text:
`Usage: *.giftpoke @user <slot>*
OR reply to someone's message: *.giftpoke <slot>*

Example: \`.giftpoke @user 2\` — gives your slot-2 Pokémon to that trainer.
Example: reply to their message and type \`.giftpoke 2\`

Type *.party* to see your party slots.
*Note: You can only give Pokémon from your party, not PC.*`,
      }, { quoted: msg });
    }

    const slotNum = parseInt(slotArg);

    if (sender === targetJid) {
      return sock.sendMessage(jid, { text: "❌ You can't gift a Pokémon to yourself!" }, { quoted: msg });
    }

    if (isNaN(slotNum) || slotNum < 1 || slotNum > 6) {
      return sock.sendMessage(jid, {
        text: "❌ Invalid slot! Choose between *1* and *6*.\nType *.party* to see your slots.",
      }, { quoted: msg });
    }

    // Load sender's trainer & party
    const senderTrainer = await getTrainer(sender);
    if (!senderTrainer) {
      return sock.sendMessage(jid, { text: "❌ Start your journey first! Use *.startjourney*" }, { quoted: msg });
    }

    const rawParty = await getTrainerParty(sender);
    if (!rawParty || rawParty.length === 0) {
      return sock.sendMessage(jid, { text: "❌ Your party is empty!" }, { quoted: msg });
    }

    // Order the party by trainer.party ID array so slot numbers match .party display
    const partyIdArray = senderTrainer.party || [];
    const idMap = {};
    for (const p of rawParty) idMap[(p._id || p.id)?.toString()] = p;
    const party = partyIdArray.map(id => idMap[id?.toString()]).filter(Boolean);
    // Append any Pokémon not yet in the ID array (safety fallback)
    for (const p of rawParty) {
      const key = (p._id || p.id)?.toString();
      if (!party.some(x => (x._id || x.id)?.toString() === key)) party.push(p);
    }

    if (party.length === 1) {
      return sock.sendMessage(jid, {
        text: "❌ You can't give away your last Pokémon!",
      }, { quoted: msg });
    }

    if (slotNum > party.length) {
      return sock.sendMessage(jid, {
        text: `❌ You only have *${party.length}* Pokémon in your party. Choose slot 1–${party.length}.`,
      }, { quoted: msg });
    }

    const pokemonToGift = party[slotNum - 1];
    if (!pokemonToGift) {
      return sock.sendMessage(jid, { text: "❌ No Pokémon found in that slot!" }, { quoted: msg });
    }

    const pokeName = pokemonToGift.displayName || pokemonToGift.name;
    const pokeId   = (pokemonToGift._id || pokemonToGift.id)?.toString();

    // Block gifting the starter Pokémon
    if (pokemonToGift.isStarter) {
      return sock.sendMessage(jid, {
        text: `❌ *${pokeName}* is your Starter Pokémon — it can never be given away!

🏅 Your starter is a lifelong partner. Use a different slot.`,
      }, { quoted: msg });
    }

    // Check keystone — can't send a Pokémon holding the keystone
    if (senderTrainer.keystoneEquippedTo === pokeId) {
      return sock.sendMessage(jid, {
        text: `❌ *${pokeName}* is holding your Key Stone!\nUnequip it first: *.unequip ${pokeName.toLowerCase()}*`,
      }, { quoted: msg });
    }

    // Load recipient's trainer
    const recipientTrainer = await getTrainer(targetJid);
    if (!recipientTrainer) {
      return sock.sendMessage(jid, {
        text: `❌ @${targetJid.split("@")[0]} hasn't started their Pokémon journey yet!`,
        mentions: [targetJid],
      }, { quoted: msg });
    }

    if (senderTrainer._id && recipientTrainer._id && String(senderTrainer._id) === String(recipientTrainer._id)) {
      return sock.sendMessage(jid, { text: "These are linked profiles of the same trainer." }, { quoted: msg });
    }
    // Move the Pokémon
    // 1. Remove from sender's party & PC lists
    await removeFromParty(sender, pokeId);
    await removeFromPC(sender, pokeId);

    // 2. Update the Pokémon's owner in DB.
    // The Pokémon queries use ownerJid; writing to `owner` leaves the
    // document attached to the sender and makes it invisible to the
    // recipient's party/PC views.
    await updatePokemon(pokemonToGift._id, { ownerJid: targetJid });

    // 3. Add to recipient's party or PC
    const recipientPartyFull = (recipientTrainer.party || []).length >= 6;
    if (!recipientPartyFull) {
      await addToParty(targetJid, pokeId);
      await updatePokemon(pokemonToGift._id, { inParty: true });
    } else {
      await addToPC(targetJid, pokeId);
      await updatePokemon(pokemonToGift._id, { inParty: false });
    }
    const { monitorAction } = await import("../../lib/abuseMonitor.mjs");
    await monitorAction({ kind: "transfer", actorId: sender, peerId: targetJid, asset: `pokemon:${pokeId}`, eventKey: msg.key.id });

    // Do not leave the transferred Pokémon selected as the sender's lead.
    if (senderTrainer.leadPokemonId?.toString() === pokeId) {
      await updateTrainer(sender, { leadPokemonId: null });
    }

    const dest        = recipientPartyFull ? "📦 PC" : "🎒 Party";
    const senderName  = senderTrainer.username || msg.pushName || "Trainer";
    const recipName   = recipientTrainer.username || targetJid.split("@")[0];

    await sock.sendMessage(jid, {
      text:
`🎁 *POKÉMON GIFTED!*

*${senderName}* gave *${pokeName}* to @${targetJid.split("@")[0]}!

🐉 *${pokeName}* Lv.${pokemonToGift.level}
❤️ HP: ${pokemonToGift.hp}/${pokemonToGift.maxHp}
⚔️ Attack: ${pokemonToGift.attack}
🛡️ Defense: ${pokemonToGift.defense}

Sent to: ${dest}`,
      mentions: [targetJid],
    }, { quoted: msg });
  },
};
