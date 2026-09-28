import "reflect-metadata";
import assert = require("node:assert/strict");
import { NestFactory } from "@nestjs/core";
import IORedis from "ioredis";
import axios from "axios";
import { readFileSync } from "node:fs";
import { AppModule } from "../apps/api/src/app.module";
import { PrismaService } from "../apps/api/src/prisma/prisma.service";
import { RemindersService } from "../apps/api/src/reminders/reminders.service";
import { WhatsAppService } from "../apps/api/src/whatsapp/whatsapp.service";
import { startReminderWorker } from "../apps/worker/src/main";
import { isolatedAssistantEnvironment } from "./assistant-test-environment";

async function main() {
  if (process.env.LIA_ASSISTANT_E2E !== "1") throw new Error("Defina LIA_ASSISTANT_E2E=1.");
  const cleanup = await isolatedAssistantEnvironment();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const prisma = app.get(PrismaService);
  const reminders = app.get(RemindersService);
  const messaging = app.get(WhatsAppService);
  const connection = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
  const telegramId = "9999990001";
  const deliveries: Array<{ at: number; method: string; body: any }> = [];
  const originalFetch = globalThis.fetch;
  const originalAdapter = axios.defaults.adapter;
  const capture = (url: string, body: any) => {
    assert(url.startsWith("https://api.telegram.org/bottest-only-token/"), "Teste tentou enviar a um destino real.");
    if (body.chat_id) assert.equal(String(body.chat_id), telegramId);
    deliveries.push({ at: Date.now(), method: url.split("/").pop()!, body });
    console.log("TELEGRAM SIMULADO", JSON.stringify({ method: url.split("/").pop(), text: body.text, keyboard: body.reply_markup }));
    if (url.endsWith("/getFile")) return { ok: true, result: { file_path: "test.wav" } };
    return { ok: true, result: { message_id: deliveries.length } };
  };
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === "https://api.telegram.org/file/bottest-only-token/test.wav") return new Response(new Uint8Array(readFileSync(process.env.LIA_TEST_AUDIO_PATH!)), { headers: { "Content-Type": "audio/wav" } });
    if (url.startsWith("https://api.telegram.org/")) return new Response(JSON.stringify(capture(url, JSON.parse(String(init?.body)))), { status: 200 });
    return originalFetch(input, init);
  };
  axios.defaults.adapter = async (config) => ({ data: capture(config.url!, typeof config.data === "string" ? JSON.parse(config.data) : config.data), status: 200, statusText: "OK", headers: {}, config });
  const worker = startReminderWorker(prisma, connection);
  try {
    await worker.ready;
    const user = await prisma.user.create({ data: { whatsappId: "assistant-e2e-delivery", phone: telegramId, name: "Teste", timezone: "America/Sao_Paulo", onboardingCompletedAt: new Date() } });
    await prisma.whatsAppIdentity.create({ data: { userId: user.id, provider: "telegram", externalId: telegramId, phone: telegramId } });
    if (process.env.LIA_TEST_AUDIO_PATH) {
      const audio = await messaging.processInbound({ provider: "telegram", externalId: "test-audio", waId: telegramId, phone: telegramId, type: "audio", mediaId: "test-file", mimeType: "audio/wav", raw: {} });
      console.log("CHAT ÁUDIO", audio.responseText);
      console.log("TRANSCRIÇÃO", await prisma.actionLog.findMany({ where: { userId: user.id, action: { in: ["audio_transcribed", "audio_transcription_failed"] } }, select: { action: true, output: true } }));
      assert(await prisma.task.findFirst({ where: { userId: user.id, title: { contains: "contrato", mode: "insensitive" } } }), "O áudio não criou a tarefa de revisar o contrato.");
      console.log("PASS áudio: download Telegram simulado, transcrição OpenAI real e tarefa no banco");
    }
    const inbound = (text: string, id: string) => messaging.processInbound({ provider: "telegram", externalId: id, waId: telegramId, phone: telegramId, type: "text", text, raw: {} });
    const before = Date.now();
    const first = await inbound("Me lembre de beber água de 1 em 1 minuto por 3 minutos", "test-routine");
    console.log("CHAT", first.responseText);
    assert(!first.duplicate);
    assert((await inbound("Me lembre de beber água de 1 em 1 minuto por 3 minutos", "test-routine")).duplicate);
    const routine = await prisma.reminder.findFirstOrThrow({ where: { userId: user.id } });
    assert(routine.scheduledAt.getTime() - before >= 59_000, "Rotina começou cedo demais.");
    assert(routine.recurrenceRule?.includes("INTERVAL=1"));
    assert.equal(await prisma.reminder.count({ where: { userId: user.id } }), 1, "Webhook duplicou a rotina.");

    // Fast first delivery, then a real one-minute repeat, using the production worker.
    const alert = await reminders.create(user.id, { message: "Tomar banho", scheduledAt: new Date(Date.now() + 1500).toISOString(), requiresAcknowledgement: true, acknowledgementIntervalMinutes: 1 });
    const deadline = Date.now() + 195_000;
    let acknowledged = false;
    let waterResponses = 0;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const waterSends = deliveries.filter((d) => d.method === "sendMessage" && /Hora de beber/.test(d.body.text));
      if (waterSends.length > waterResponses) {
        const notice = waterSends[waterResponses];
        const buttons = notice.body.reply_markup?.inline_keyboard.flat();
        assert.equal(buttons?.length, 3, "Rotina sem os três botões.");
        assert.equal(buttons[0].text, "💧 Já bebi");
        assert.equal(buttons[0].style, "success");
        assert(buttons.every((button: any) => Buffer.byteLength(button.callback_data) <= 64));
        const reminderId = buttons[0].callback_data.split(":")[1];
        const cb = (action: string, event: string) => ({ updateId: event, callbackQueryId: event, userId: telegramId, chatId: telegramId, messageId: 10 + waterResponses, messageText: "💧 Hora de beber água!", data: `reminder_${action}:${reminderId}`, raw: {} });
        if (waterResponses === 0) {
          assert((await messaging.processTelegramCallback(cb("wait", "water-wait"))).responded);
          assert((await messaging.processTelegramCallback(cb("wait", "water-wait"))).duplicate);
          assert.equal((await prisma.reminder.findUniqueOrThrow({ where: { id: reminderId } })).acknowledgedAt, null);
          assert((await messaging.processTelegramCallback(cb("ack", "water-ack"))).acknowledged);
          assert((await messaging.processTelegramCallback(cb("ack", "water-ack"))).duplicate);
          assert((await prisma.reminder.findUniqueOrThrow({ where: { id: reminderId } })).acknowledgedAt);
          assert(deliveries.some((d) => d.method === "editMessageText" && /Concluído neste horário/.test(d.body.text)));
          assert.equal(await worker.queue.getJob(`reminder-ack-${reminderId}-a`), undefined, "Rotina criou repetição extra de confirmação.");
        } else if (waterResponses === 1) {
          assert((await messaging.processTelegramCallback(cb("skip", "water-skip"))).skipped);
          const skipped = await prisma.reminder.findUniqueOrThrow({ where: { id: reminderId } });
          assert.equal(skipped.status, "CANCELLED");
          assert.equal(skipped.acknowledgedAt, null);
          assert((await messaging.processTelegramCallback(cb("ack", "water-stale"))).ignored, "Botão antigo concluiu aviso pulado.");
        } else {
          const foreignCallback = { ...cb("ack", "water-foreign"), userId: "9999990002", chatId: "9999990002" };
          assert((await messaging.processTelegramCallback(foreignCallback)).ignored);
          assert.equal((await prisma.reminder.findUniqueOrThrow({ where: { id: reminderId } })).acknowledgedAt, null);
        }
        waterResponses++;
        console.log(`PASS botões da rotina: ocorrência ${waterResponses}, próximos avisos preservados`);
      }
      const alertSends = deliveries.filter((d) => d.body.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === `reminder_ack:${alert.id}`);
      if (!acknowledged && alertSends.length >= 2) {
        assert(alertSends[1].at - alertSends[0].at >= 59_000, "Repetição adiantada.");
        const callback = { updateId: "callback1", callbackQueryId: "callback1", userId: telegramId, chatId: telegramId, messageId: 2, messageText: "Tomar banho", data: `reminder_ack:${alert.id}`, raw: {} };
        assert((await messaging.processTelegramCallback(callback)).acknowledged);
        assert((await messaging.processTelegramCallback(callback)).duplicate);
        assert(deliveries.some((d) => d.method === "editMessageText" && /avisos encerrados/.test(d.body.text)));
        assert(deliveries.some((d) => d.method === "sendMessage" && /Parei os avisos/.test(d.body.text)));
        acknowledged = true;
        console.log("PASS botão confirma, atualiza mensagem, retorna confirmação e ignora callback duplicado");
      }
    }
    assert(acknowledged, "O alerta não repetiu com botão.");
    const water = deliveries.filter((d) => d.method === "sendMessage" && /Hora de beber/.test(d.body.text));
    assert.equal(water.length, 3, "Esperava três entregas reais da fila em aproximadamente três minutos.");
    assert(water[1].at - water[0].at >= 59_000 && water[1].at - water[0].at < 66_000);
    assert.equal(deliveries.filter((d) => d.body.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === `reminder_ack:${alert.id}`).length, 2, "O alerta continuou após confirmação.");
    assert.equal(await prisma.reminder.count({ where: { userId: user.id, recurrenceRule: { not: null }, status: "PENDING" } }), 0, "Rotina ultrapassou o término.");
    const foreign = await prisma.user.create({ data: { whatsappId: "assistant-e2e-other", phone: "other" } });
    await assert.rejects(() => reminders.acknowledge(foreign.id, alert.id));
    console.log("PASS envio no tempo real, repetição de um minuto, término, botão, parada, idempotência e isolamento entre usuários");
  } finally {
    await worker.close();
    await connection.quit();
    await app.close();
    globalThis.fetch = originalFetch;
    axios.defaults.adapter = originalAdapter;
    await cleanup();
  }
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
