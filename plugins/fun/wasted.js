// plugins/fun/wasted.js
// .wasted — Overlay the GTA "Wasted" screen on a replied image

export default {
  name: "wasted",
  aliases: ["gtawasted"],
  description: "Put the GTA Wasted overlay on a replied image",
  category: "fun",
  usage: ".wasted (reply to an image)",
  cooldown: 5,

  async run({ sock, msg }) {
    const jid    = msg.key.remoteJid;
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;

    if (!quoted) {
      return sock.sendMessage(jid, {
        text: "❌ Reply to an image.\n\nExample:\nReply to a photo and send *.wasted*",
      }, { quoted: msg });
    }

    const image =
      quoted.imageMessage ||
      quoted.viewOnceMessageV2?.message?.imageMessage;

    if (!image) {
      return sock.sendMessage(jid, {
        text: "❌ The replied message is not an image.",
      }, { quoted: msg });
    }

    await sock.sendMessage(jid, { react: { text: "⏳", key: msg.key } });

    try {
      // Download the replied image
      const { downloadContentFromMessage } = await import("baileys");
      const stream  = await downloadContentFromMessage(image, "image");
      const chunks  = [];
      for await (const chunk of stream) chunks.push(chunk);
      const buffer  = Buffer.concat(chunks);

      // Upload to catbox first so we have a URL
      const uploadForm = new FormData();
      uploadForm.append("reqtype", "fileupload");
      uploadForm.append(
        "fileToUpload",
        new Blob([buffer], { type: "image/jpeg" }),
        "img.jpg"
      );

      const uploadRes = await fetch("https://catbox.moe/user/api.php", {
        method: "POST",
        body: uploadForm,
      });
      if (!uploadRes.ok) throw new Error(`Upload failed with HTTP ${uploadRes.status}`);
      const imageUrl = (await uploadRes.text()).trim();

      if (!imageUrl.startsWith("https://")) throw new Error("Upload failed");

      const apiUrl = `https://some-random-api.com/canvas/overlay/wasted?avatar=${encodeURIComponent(imageUrl)}`;
      const imgRes = await fetch(apiUrl, { signal: AbortSignal.timeout(15_000) });
      if (!imgRes.ok) throw new Error(`Wasted image API failed with HTTP ${imgRes.status}`);
      const result = Buffer.from(await imgRes.arrayBuffer());

      await sock.sendMessage(jid, { image: result, caption: "💀 *WASTED*" }, { quoted: msg });
      await sock.sendMessage(jid, { react: { text: "✅", key: msg.key } });
    } catch (err) {
      console.error("[wasted]", err?.message);
      await sock.sendMessage(jid, {
        text: `❌ Failed to create wasted image: ${err.message}`,
      }, { quoted: msg });
      await sock.sendMessage(jid, { react: { text: "❌", key: msg.key } });
    }
  },
};
