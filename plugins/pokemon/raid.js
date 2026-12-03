import { readFile } from "node:fs/promises";

const RAID_URL = "https://aidoru.zone.id/battle?view=raids";
const PREVIEW_IMAGE_URL = new URL("../../assets/raid-preview.jpg", import.meta.url);
let previewThumbnailPromise;

function getPreviewThumbnail() {
  if (!previewThumbnailPromise) {
    previewThumbnailPromise = readFile(PREVIEW_IMAGE_URL).catch(() => null);
  }
  return previewThumbnailPromise;
}

export default {
  name: "raid",
  aliases: ["raids"],
  category: "pokemon",
  cooldown: 5,
  description: "Open the AIDORU co-op Pokémon raids",
  usage: ".raid",

  async run({ sock, msg }) {
    const chatId = msg.key.remoteJid || msg.key.participant;
    if (!chatId) return;

    const text = `🌌 *AIDORU CO-OP RAIDS*\n\nTeam up with 2 or 4 trainers, choose your Pokémon moves, and take on a legendary boss.\n\n⚔️ Open raids or start your own:\n${RAID_URL}`;
    const linkPreview = {
      "canonical-url": RAID_URL,
      "matched-text": RAID_URL,
      title: "🌌 AIDORU Co-op Pokémon Raids",
      description: "Choose a 2- or 4-trainer team and battle a legendary Pokémon together.",
      jpegThumbnail: await getPreviewThumbnail(),
    };

    try {
      return await sock.sendMessage(chatId, { text, linkPreview }, { quoted: msg });
    } catch (error) {
      console.warn("[raid] link preview failed; sending text fallback:", error?.message || error);
      return sock.sendMessage(chatId, { text }, { quoted: msg });
    }
  },
};
