const running = new Set();
export async function withBattleAction(context, execute) {
  const chat = context.msg.key.remoteJid;
  if (running.has(chat)) return context.sock.sendMessage(chat, { text: "⏳ The current battle action is finishing. Please try again in a moment." });
  running.add(chat);
  try { return await execute(); } finally { running.delete(chat); }
}
export function battleLogText(text) {
  return String(text).replace(/\s+'s /g, "'s ").replace(/@discord:(\d+)/g, "<@$1>")
    .replace(/dealt a damage of (\d+)/g, "dealt *$1* damage");
}
export function stabNotice(pokemon, move) {
  if (!(move?.power > 0) || !(pokemon.types || []).includes(move.type)) return null;
  return `⚡ *STAB Bonus activated!* ${pokemon.displayName || pokemon.name} used a matching *${move.type}*-type move — damage boosted by *1.5×*!`;
}
export const sendBattleLog = (sock, chat, text, mentions = []) =>
  sock.sendMessage(chat, { text: battleLogText(text), mentions });
