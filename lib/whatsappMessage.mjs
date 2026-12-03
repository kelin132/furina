const MESSAGE_WRAPPER_KEYS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "deviceSentMessage",
  "editedMessage",
];

export function unwrapWhatsAppMessageContent(message) {
  let content = message;
  const seen = new Set();
  for (let depth = 0; depth < 8; depth += 1) {
    if (!content || typeof content !== "object" || seen.has(content)) break;
    seen.add(content);
    const wrapper = MESSAGE_WRAPPER_KEYS.find((key) => {
      const nested = content[key]?.message;
      return nested && typeof nested === "object";
    });
    if (!wrapper) break;
    content = content[wrapper].message;
  }
  return content && typeof content === "object" ? content : {};
}

export function getWhatsAppMessageText(message) {
  const content = unwrapWhatsAppMessageContent(message);
  const candidates = [
    content.conversation,
    content.extendedTextMessage?.text,
    content.imageMessage?.caption,
    content.videoMessage?.caption,
    content.documentMessage?.caption,
    content.buttonsResponseMessage?.selectedDisplayText,
    content.listResponseMessage?.title,
    content.templateButtonReplyMessage?.selectedDisplayText,
    content.interactiveResponseMessage?.body?.text,
  ];
  return candidates.find((value) => typeof value === "string") || "";
}

export function normalizeWhatsAppMessage(msg) {
  if (!msg || typeof msg !== "object" || !msg.message) return msg;
  const message = unwrapWhatsAppMessageContent(msg.message);
  return message === msg.message ? msg : { ...msg, message };
}
