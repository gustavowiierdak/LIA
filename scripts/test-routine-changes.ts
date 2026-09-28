import "reflect-metadata";
import assert = require("node:assert/strict");
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../apps/api/src/app.module";
import { AiOrchestratorService } from "../apps/api/src/ai/ai-orchestrator.service";
import { AiToolsService } from "../apps/api/src/ai/ai-tools.service";
import { PrismaService } from "../apps/api/src/prisma/prisma.service";
import { RemindersService } from "../apps/api/src/reminders/reminders.service";
import { RoutineWorkflowService } from "../apps/api/src/ai/routine-workflow.service";
import { decodeDailyRoutine, encodeDailyRoutine, nextDailyRoutineOccurrence } from "@assessor/contracts";
import { isolatedAssistantEnvironment } from "./assistant-test-environment";

async function main() {
  const cleanup = await isolatedAssistantEnvironment();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const prisma = app.get(PrismaService), ai = app.get(AiOrchestratorService), tools = app.get(AiToolsService), reminders = app.get(RemindersService);
  const timezone = "America/Sao_Paulo";
  try {
    const user = await prisma.user.create({ data: { whatsappId: "routine-change-test", phone: "routine-change-test", timezone } });
    const other = await prisma.user.create({ data: { whatsappId: "routine-change-other", phone: "routine-change-other", timezone } });
    const schedule = { timezone, intervalMinutes: 1, startMinute: 480, endMinute: 1080 };
    const original = await reminders.create(user.id, { message: "beber água", scheduledAt: nextDailyRoutineOccurrence(schedule, new Date()).toISOString(), recurrenceRule: encodeDailyRoutine(schedule) });
    // Reproduce the bad draft left by the previous version, not only a clean conversation.
    await prisma.userPreference.create({ data: { userId: user.id, key: "pending_routine_workflow", value: JSON.stringify({ message: "nao precisa mais r me lembre de 10 em 10", intervalMinutes: 1, startAt: new Date().toISOString(), createdAt: new Date().toISOString() }) } });
    const request = "nao precisa mais me lembrar de 1 em 1 minuto me lembre de 10 em 10";
    const response = await ai.handleText(user.id, request, timezone);
    console.log(response);
    assert(/beber água/.test(response) && /10 minutos/.test(response) && /08:00 às 18:00/.test(response));
    assert.equal(await prisma.reminder.count({ where: { userId: user.id } }), 1);
    assert.equal(await prisma.userPreference.count({ where: { userId: user.id, key: "pending_routine_workflow" } }), 0);
    const followUp = await ai.handleText(user.id, "mesmo horario que ja tava", timezone);
    assert(/08:00 às 18:00/.test(followUp) && /confirm/i.test(followUp));
    assert.equal(await prisma.confirmation.count({ where: { userId: user.id, status: "PENDING" } }), 1);
    console.log("PASS contexto, rascunho antigo, mesmo horário e confirmação obrigatória");

    // Simulate a delivery while the user is thinking: the original ID is no longer pending.
    await prisma.reminder.update({ where: { id: original.id }, data: { status: "SENT", sentAt: new Date() } });
    const descendant = await reminders.create(user.id, { message: original.message, scheduledAt: new Date(Date.now() + 120000).toISOString(), recurrenceRule: original.recurrenceRule! });
    const confirmed = await ai.handleText(user.id, "sim", timezone);
    console.log(confirmed);
    assert(/Rotina atualizada/.test(confirmed));
    const active = await prisma.reminder.findMany({ where: { userId: user.id, status: "PENDING" } });
    assert.equal(active.length, 1);
    assert.equal(decodeDailyRoutine(active[0].recurrenceRule!)?.intervalMinutes, 10);
    assert.equal(decodeDailyRoutine(active[0].recurrenceRule!)?.startMinute, 480);
    assert.equal(decodeDailyRoutine(active[0].recurrenceRule!)?.endMinute, 1080);
    assert.equal((await prisma.reminder.findUniqueOrThrow({ where: { id: descendant.id } })).status, "CANCELLED");
    const confirmation = await prisma.confirmation.findFirstOrThrow({ where: { userId: user.id, status: "CONFIRMED" } });
    await assert.rejects(() => tools.confirm(user.id, confirmation.id));
    await assert.rejects(() => tools.execute(other.id, "update_routine", { reminderId: active[0].id, intervalMinutes: 20 }));
    console.log("PASS substituição sem duplicação, avanço da fila, repetição da confirmação e isolamento");

    await reminders.create(user.id, { message: "Alongar pernas", scheduledAt: new Date(Date.now() + 120000).toISOString(), recurrenceRule: encodeDailyRoutine(schedule) });
    const ambiguous = await ai.handleText(user.id, "mude para 20 minutos", timezone);
    assert(/Qual rotina/.test(ambiguous));
    const selected = await ai.handleText(user.id, "a de água", timezone);
    assert(/beber água/.test(selected) && /20 minutos/.test(selected));
    assert.equal(await prisma.reminder.count({ where: { userId: user.id, status: "PENDING" } }), 2);
    console.log("PASS desambiguação por nome sem alterar a outra rotina");
    await ai.handleText(user.id, "não", timezone);
    assert.equal(await prisma.confirmation.count({ where: { userId: user.id, status: "PENDING" } }), 0);
    assert.equal(await app.get(RoutineWorkflowService).handle(user.id, "Mude minha reunião para 16h", timezone), undefined);
    console.log("PASS recusa da alteração e compromisso não confundido com rotina");
    await tools.execute(user.id, "update_routine", { reminderId: active[0].id, intervalMinutes: 20 });
    const pending = await prisma.confirmation.findFirstOrThrow({ where: { userId: user.id, status: "PENDING" } });
    const parallel = await Promise.allSettled([tools.confirm(user.id, pending.id), tools.confirm(user.id, pending.id)]);
    assert.equal(parallel.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(await prisma.reminder.count({ where: { userId: user.id, status: "PENDING" } }), 2);
    console.log("PASS duas confirmações simultâneas não duplicam a rotina");
  } finally { await app.close(); await cleanup(); }
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
