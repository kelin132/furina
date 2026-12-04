// plugins/utilities/reqbot.js
const REQUEST_GROUP_URL = "https://chat.whatsapp.com/IKmXYlquumT5kY23IhKuAq?s=cl&p=a&iam=2";

export default {
  name: "reqbot",
  description: "Request the bot to be added to your group",
  category: "main",
  usage: ".reqbot",
  aliases: ["botrequest", "requestbot"],
  cooldown: 30,
  isOwner: false,
  isAdmin: false,
  isPremium: false,
  version: "1.1.0",

  async run({ sock, msg }) {
    const jid = msg.key.remoteJid;
    return sock.sendMessage(jid, {
      text:
        `*Request a bot for your group*\n\n` +
        `Join the official AIDORU request group here:\n${REQUEST_GROUP_URL}\n\n` +
        `Share your group invite link in that group for review.\n\n` +
        `Have fun.`,
    }, { quoted: msg });
  }
};
