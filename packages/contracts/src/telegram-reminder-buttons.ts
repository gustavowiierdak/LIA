/** Telegram callback_data is limited to 64 bytes; no userId or mutable data. */
export function reminderKeyboard(id: string, message: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Identificador de lembrete inválido.");
  const water = /(?:beber|tomar)\s+(?:mais\s+)?(?:água|agua)|hidratar/i.test(message);
  const done = water ? "💧 Já bebi" : /\b(buscar|levar|sair|ir|pegar)\b/i.test(message) ? "✅ Já fui" : "✅ Já fiz";
  return { inline_keyboard: [
    [{ text: done, callback_data: `reminder_ack:${id}`, style: "success" },
      { text: "⏳ Ainda não", callback_data: `reminder_wait:${id}`, style: "primary" }],
    [{ text: "⏭ Pular este aviso", callback_data: `reminder_skip:${id}` }],
  ] };
}
