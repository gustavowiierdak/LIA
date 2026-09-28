import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../apps/api/src/app.module";
import { AiOrchestratorService } from "../apps/api/src/ai/ai-orchestrator.service";
import { AiToolsService } from "../apps/api/src/ai/ai-tools.service";
import { PrismaService } from "../apps/api/src/prisma/prisma.service";
import { ReminderQueueService } from "../apps/api/src/queues/reminder-queue.service";
import { RemindersService } from "../apps/api/src/reminders/reminders.service";
import { isolatedAssistantEnvironment } from "./assistant-test-environment";
import { decodeDailyRoutine, nextDailyRoutineOccurrence } from "@assessor/contracts";

const timezone = "America/Sao_Paulo";

type TestContext = {
  userId: string;
  ai: AiOrchestratorService;
  tools: AiToolsService;
  prisma: PrismaService;
  reminders: RemindersService;
};

type Scenario = {
  name: string;
  run: (context: TestContext) => Promise<void>;
};

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function timeAt(daysFromToday: number, hour: number, minute = 0) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  const localDate = new Date(`${year}-${month}-${day}T12:00:00.000Z`);
  localDate.setUTCDate(localDate.getUTCDate() + daysFromToday);
  const date = localDate.toISOString().slice(0, 10);
  const nominal = new Date(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00.000Z`);
  const timezoneName = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "shortOffset", hour: "2-digit" })
    .formatToParts(new Date(`${date}T12:00:00.000Z`))
    .find((part) => part.type === "timeZoneName")?.value ?? "GMT+0";
  const match = timezoneName.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
  const offset = match ? (Number(match[2]) * 60 + Number(match[3] ?? 0)) * (match[1] === "+" ? 1 : -1) : 0;
  return new Date(nominal.getTime() - offset * 60_000);
}

function localHour(value: Date) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(value));
}

function assertNaturalResponse(response: string) {
  expect(response.length <= 2_000, "A resposta ficou longa demais para um chat.");
  expect(!/com carinho|sua assessora pessoal/i.test(response), "A resposta voltou a usar assinatura.");
  expect(!/^\|.+\|$/m.test(response), "A resposta usou uma tabela Markdown.");
}

const scenarios: Scenario[] = [
  {
    name: "tarefas: concluir, listar e excluir com confirmação",
    async run({ ai, tools, prisma, userId }) {
      await tools.execute(userId, "create_task", { title: "Enviar orçamento" });
      await tools.execute(userId, "create_task", { title: "Comprar papel" });
      await ai.handleText(userId, "Concluí a tarefa enviar orçamento.", timezone);
      expect(await prisma.task.count({ where: { userId, status: "COMPLETED" } }) === 1, "Não concluiu a tarefa.");
      const pending = await ai.handleText(userId, "Quais tarefas estão pendentes?", timezone);
      expect(/comprar papel/i.test(pending), "Não listou a tarefa pendente.");
      await ai.handleText(userId, "Exclua a tarefa comprar papel.", timezone);
      expect(await prisma.task.count({ where: { userId } }) === 2, "Excluiu sem confirmação.");
      await ai.handleText(userId, "sim", timezone);
      expect(await prisma.task.count({ where: { userId } }) === 1, "Não excluiu após confirmar.");
    },
  },
  {
    name: "sim em conversa não vira erro de confirmação pendente",
    async run({ ai, userId }) {
      const response = await ai.handleText(userId, "sim", timezone);
      expect(!/Não encontrei nenhuma confirmação pendente/i.test(response), "Interceptou um sim fora de uma alteração.");
    },
  },
  {
    name: "organização do dia com tarefas e compromissos",
    async run({ ai, tools, userId }) {
      await tools.execute(userId, "create_task", { title: "Finalizar relatório", priority: "HIGH" });
      await tools.execute(userId, "create_appointment", { title: "Revisão semanal", startAt: timeAt(1, 10).toISOString(), endAt: timeAt(1, 11).toISOString() });
      const response = await ai.handleText(userId, "Organize meu dia de amanhã com minha agenda e tarefas.", timezone);
      expect(/relatório|relatorio/i.test(response) && /revisão|revisao/i.test(response), "Plano não combinou tarefa e agenda.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "rotina de um minuto com janela diária em duas mensagens",
    async run({ ai, prisma, userId }) {
      const question = await ai.handleText(userId, "me lembre de beber agua de 1 em um minuto", timezone);
      expect(/até que horas/i.test(question), "Não perguntou apenas até quando.");
      expect(!/início|texto|HH:MM/i.test(question), "Pediu informação desnecessária.");
      const response = await ai.handleText(userId, "todos os dias das 08 as 18", timezone);
      const reminders = await prisma.reminder.findMany({ where: { userId } });
      expect(reminders.length === 1, "A rotina diária não foi criada.");
      const schedule = decodeDailyRoutine(reminders[0].recurrenceRule!);
      expect(schedule?.intervalMinutes === 1 && schedule.startMinute === 480 && schedule.endMinute === 1080, "Janela ou intervalo incorretos.");
      expect(reminders[0].scheduledAt > new Date(), "Primeiro aviso ficou no passado.");
      expect(nextDailyRoutineOccurrence(schedule, new Date("2026-09-25T20:59:00Z")).toISOString() === "2026-09-25T21:00:00.000Z", "Perdeu último aviso das 18h.");
      expect(nextDailyRoutineOccurrence(schedule, new Date("2026-09-25T21:00:00Z")).toISOString() === "2026-09-26T11:00:00.000Z", "Rotina não voltou às 8h amanhã.");
      console.log(JSON.stringify({ question, response }));
      assertNaturalResponse(response);
    },
  },
  {
    name: "criação de várias tarefas em uma mensagem",
    async run({ ai, prisma, userId }) {
      const response = await ai.handleText(userId, "Crie estas tarefas: revisar a proposta, atualizar a dashboard comercial e ligar para o Juliano.", timezone);
      const tasks = await prisma.task.findMany({ where: { userId } });
      expect(tasks.length === 3, `Esperava 3 tarefas, mas encontrei ${tasks.length}.`);
      expect(/3 tarefas criadas/i.test(response), "A confirmação não resumiu as três tarefas.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "compromisso com data natural e duração",
    async run({ ai, prisma, userId }) {
      const response = await ai.handleText(userId, "Agende uma reunião com a equipe amanhã às 14h por 30 minutos.", timezone);
      const appointments = await prisma.appointment.findMany({ where: { userId } });
      expect(appointments.length === 1, "O compromisso não foi criado.");
      expect(localHour(appointments[0].startAt) === 14, "O compromisso não foi salvo às 14h no fuso do usuário.");
      expect(appointments[0].endAt.getTime() - appointments[0].startAt.getTime() === 30 * 60_000, "A duração não ficou em 30 minutos.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "detecção de conflito sem criar evento indevido",
    async run({ ai, tools, prisma, userId }) {
      await tools.execute(userId, "create_appointment", { title: "Reunião existente", startAt: timeAt(1, 14).toISOString(), endAt: timeAt(1, 15).toISOString() });
      const response = await ai.handleText(userId, "Agende uma conversa com Pedro amanhã às 14h30 por 30 minutos.", timezone);
      const appointments = await prisma.appointment.findMany({ where: { userId } });
      expect(appointments.length === 1, "A LIA criou um compromisso mesmo com conflito.");
      expect(/conflito|já tem|ocupad/i.test(response), "A resposta não explicou o conflito.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "alteração protegida por confirmação",
    async run({ ai, tools, prisma, userId }) {
      await tools.execute(userId, "create_appointment", { title: "Reunião da equipe", startAt: timeAt(1, 14).toISOString(), endAt: timeAt(1, 15).toISOString() });
      const request = await ai.handleText(userId, "Mude a reunião da equipe de amanhã das 14h para 16h, mantendo uma hora.", timezone);
      const pending = await prisma.confirmation.count({ where: { userId, status: "PENDING", action: "update_appointment" } });
      let appointment = await prisma.appointment.findFirstOrThrow({ where: { userId } });
      expect(pending === 1, "A alteração não gerou uma confirmação pendente.");
      expect(localHour(appointment.startAt) === 14, "A reunião foi alterada antes da confirmação.");
      expect(/confirma|posso atualizar/i.test(request), "A LIA não pediu confirmação da alteração.");
      const confirmed = await ai.handleText(userId, "sim", timezone);
      appointment = await prisma.appointment.findFirstOrThrow({ where: { userId } });
      expect(localHour(appointment.startAt) === 16, "A alteração confirmada não foi aplicada.");
      assertNaturalResponse(confirmed);
    },
  },
  {
    name: "cancelamento protegido por confirmação",
    async run({ ai, tools, prisma, userId }) {
      await tools.execute(userId, "create_appointment", { title: "Consulta médica", startAt: timeAt(1, 9).toISOString(), endAt: timeAt(1, 10).toISOString() });
      const request = await ai.handleText(userId, "Cancele minha consulta médica de amanhã.", timezone);
      let appointment = await prisma.appointment.findFirstOrThrow({ where: { userId } });
      expect(appointment.status === "SCHEDULED", "O compromisso foi cancelado antes da confirmação.");
      expect(/confirma|posso cancelar/i.test(request), "A LIA não pediu confirmação do cancelamento.");
      await ai.handleText(userId, "confirmo", timezone);
      appointment = await prisma.appointment.findFirstOrThrow({ where: { userId } });
      expect(appointment.status === "CANCELLED", "O cancelamento confirmado não foi aplicado.");
    },
  },
  {
    name: "lembrete único no fuso do usuário",
    async run({ ai, prisma, userId }) {
      const response = await ai.handleText(userId, "Me lembre amanhã às 10h de pagar o fornecedor.", timezone);
      const reminders = await prisma.reminder.findMany({ where: { userId } });
      expect(reminders.length === 1, "O lembrete não foi criado.");
      expect(localHour(reminders[0].scheduledAt) === 10, "O lembrete não foi salvo às 10h no fuso do usuário.");
      expect(reminders[0].requiresAcknowledgement, "O lembrete pessoal único não ativou a confirmação persistente.");
      expect(reminders[0].acknowledgementIntervalMinutes === 5, "O lembrete pessoal não repetirá a cada 5 minutos.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "rotina futura com intervalo e período completos",
    async run({ ai, prisma, userId }) {
      const response = await ai.handleText(userId, "Amanhã, me lembre de beber água de 30 em 30 minutos das 8h às 10h.", timezone);
      const reminders = await prisma.reminder.findMany({ where: { userId } });
      expect(reminders.length === 1, "A rotina não foi criada diretamente.");
      expect(localHour(reminders[0].scheduledAt) === 8, "A rotina não começa às 8h.");
      expect(reminders[0].recurrenceRule?.includes("INTERVAL=30"), "A recorrência de 30 minutos não foi salva.");
      expect(/lembrete criado/i.test(response), "A resposta não confirmou a rotina.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "consulta da agenda com dois compromissos",
    async run({ ai, tools, userId }) {
      await tools.execute(userId, "create_appointment", { title: "Reunião comercial", startAt: timeAt(1, 9).toISOString(), endAt: timeAt(1, 10).toISOString() });
      await tools.execute(userId, "create_appointment", { title: "Consulta odontológica", startAt: timeAt(1, 15).toISOString(), endAt: timeAt(1, 16).toISOString() });
      const response = await ai.handleText(userId, "O que tenho amanhã?", timezone);
      expect(/reunião comercial/i.test(response) && /consulta odontológica/i.test(response), "A consulta não mostrou os dois compromissos.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "memória de preferência entre mensagens",
    async run({ ai, userId }) {
      await ai.handleText(userId, "Eu prefiro respostas curtas e diretas.", timezone);
      const response = await ai.handleText(userId, "Como eu prefiro que você responda?", timezone);
      expect(/curtas?|diretas?/i.test(response), "A LIA não recuperou a preferência lembrada.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "pedido misto de compromisso e tarefa",
    async run({ ai, prisma, userId }) {
      const response = await ai.handleText(userId, "Agende uma reunião de vendas amanhã às 11h por 30 minutos e crie a tarefa enviar a proposta.", timezone);
      const [appointments, tasks] = await Promise.all([
        prisma.appointment.count({ where: { userId } }),
        prisma.task.count({ where: { userId } }),
      ]);
      expect(appointments === 1 && tasks === 1, "O pedido misto não executou as duas ações.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "pergunta curta quando falta apenas o horário",
    async run({ ai, prisma, userId }) {
      const question = await ai.handleText(userId, "Agende meu dentista amanhã.", timezone);
      expect(await prisma.appointment.count({ where: { userId } }) === 0, "Foi criado um compromisso sem horário.");
      expect(/horário|que horas/i.test(question), "A LIA não perguntou o horário ausente.");
      expect(question.length < 500, "A pergunta de esclarecimento ficou longa demais.");
      const response = await ai.handleText(userId, "Às 9h, por uma hora.", timezone);
      expect(await prisma.appointment.count({ where: { userId } }) === 1, "A LIA não aproveitou a resposta no contexto.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "alerta urgente repete até a confirmação",
    async run({ ai, prisma, reminders, userId }) {
      const question = await ai.handleText(userId, "Preciso ir buscar minha esposa no hospital.", timezone);
      expect(/quando.*avis/i.test(question), "A LIA não perguntou apenas quando deveria avisar.");
      expect(question.length < 180, "A pergunta ficou longa demais.");
      expect(await prisma.reminder.count({ where: { userId } }) === 0, "O alerta foi criado antes de receber o horário.");

      const before = Date.now();
      const response = await ai.handleText(userId, "Daqui a 15 minutos.", timezone);
      const reminder = await prisma.reminder.findFirstOrThrow({ where: { userId } });
      const delayMinutes = (reminder.scheduledAt.getTime() - before) / 60_000;
      expect(delayMinutes >= 14.8 && delayMinutes <= 15.2, `O alerta ficou para ${delayMinutes.toFixed(1)} minutos.`);
      expect(reminder.requiresAcknowledgement, "O alerta não exige confirmação.");
      expect(reminder.acknowledgementIntervalMinutes === 5, "O intervalo de repetição não ficou em 5 minutos.");
      expect(/continuar avisando|confirmar que já foi/i.test(response), "A confirmação não explicou que o alerta será repetido.");

      await prisma.reminder.update({ where: { id: reminder.id }, data: { status: "SENT", sentAt: new Date() } });
      const acknowledged = await reminders.acknowledgeLatest(userId);
      expect(Boolean(acknowledged.acknowledgedAt), "A confirmação não encerrou o alerta.");
      const repeated = await reminders.acknowledge(userId, reminder.id);
      expect(repeated.alreadyAcknowledged, "A confirmação repetida não foi idempotente.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "pedido me avise daqui cria alerta com botão",
    async run({ ai, prisma, userId }) {
      const before = Date.now();
      const response = await ai.handleText(userId, "Me avise daqui 5 minutos de buscar água.", timezone);
      const reminder = await prisma.reminder.findFirstOrThrow({ where: { userId } });
      const delayMinutes = (reminder.scheduledAt.getTime() - before) / 60_000;
      expect(delayMinutes >= 4.8 && delayMinutes <= 5.2, `O alerta ficou para ${delayMinutes.toFixed(1)} minutos.`);
      expect(reminder.requiresAcknowledgement, "O pedido 'me avise daqui' não ativou o botão de confirmação.");
      expect(reminder.acknowledgementIntervalMinutes === 5, "O alerta não repetirá a cada 5 minutos.");
      expect(/buscar água/i.test(reminder.message), "A ação do lembrete não foi extraída corretamente.");
      expect(/continuar avisando|confirmar que já foi/i.test(response), "A resposta não explicou a confirmação persistente.");
      assertNaturalResponse(response);
    },
  },
  {
    name: "ação tomar banho mantém confirmação entre mensagens",
    async run({ ai, prisma, userId }) {
      const question = await ai.handleText(userId, "Preciso tomar banho.", timezone);
      expect(/quando|quanto tempo|que horas/i.test(question), "A LIA não perguntou quando deveria avisar.");
      expect(await prisma.reminder.count({ where: { userId } }) === 0, "O alerta foi criado antes do horário.");
      await ai.handleText(userId, "Daqui 2 minutos.", timezone);
      const reminder = await prisma.reminder.findFirstOrThrow({ where: { userId } });
      expect(reminder.requiresAcknowledgement, "O lembrete de tomar banho não ativou o botão.");
      expect(reminder.acknowledgementIntervalMinutes === 5, "O lembrete de tomar banho não repetirá até a confirmação.");
      expect(/tomar banho/i.test(reminder.message), "A LIA perdeu a ação entre as duas mensagens.");
    },
  },
  {
    name: "clima pergunta a cidade uma vez e memoriza por usuário",
    async run({ ai, prisma, userId }) {
      const question = await ai.handleText(userId, "Me fale todos os dias às 8h como está o tempo.", timezone);
      expect(await prisma.informationRoutine.count({ where: { userId } }) === 0, "Criou a rotina de clima sem saber a cidade.");
      expect(/qual cidade|em qual cidade/i.test(question), "Não perguntou somente a cidade ausente.");
      expect(!/fuso/i.test(question), "Tentou usar o fuso como localização.");

      const response = await ai.handleText(userId, "Ponta Grossa, Paraná.", timezone);
      const routine = await prisma.informationRoutine.findFirstOrThrow({ where: { userId } });
      const preference = await prisma.userPreference.findUnique({ where: { userId_key: { userId, key: "home_location" } } });
      expect(routine.type === "WEATHER", "A rotina não foi classificada como previsão do tempo.");
      expect(/Ponta Grossa/i.test(routine.location ?? ""), "A cidade não foi vinculada à rotina.");
      expect(/Ponta Grossa/i.test(preference?.value ?? ""), "A cidade não foi memorizada para o usuário.");
      expect(/acompanhamento ativado|previsão do tempo/i.test(response), "A resposta não confirmou a rotina de clima.");
      assertNaturalResponse(response);

      const changed = await ai.handleText(userId, "Mude minha cidade para Curitiba, Paraná.", timezone);
      const updatedRoutine = await prisma.informationRoutine.findFirstOrThrow({ where: { userId } });
      const updatedPreference = await prisma.userPreference.findUnique({ where: { userId_key: { userId, key: "home_location" } } });
      expect(/Curitiba/i.test(updatedRoutine.location ?? ""), "A rotina não acompanhou a troca de cidade.");
      expect(/Curitiba/i.test(updatedPreference?.value ?? ""), "A localização salva não foi atualizada.");
      expect(/localização atualizada|Curitiba/i.test(changed), "A troca de cidade não foi confirmada ao usuário.");
    },
  },
];

async function main() {
  if (process.env.LIA_ASSISTANT_E2E !== "1") throw new Error("Defina LIA_ASSISTANT_E2E=1 para autorizar os testes reais com o modelo configurado.");
  const cleanup = await isolatedAssistantEnvironment();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const prisma = app.get(PrismaService);
  const ai = app.get(AiOrchestratorService);
  const tools = app.get(AiToolsService);
  const reminderQueue = app.get(ReminderQueueService);
  const reminders = app.get(RemindersService);
  const results: Array<{ name: string; status: "PASS" | "FAIL"; error?: string }> = [];
  const selectedIndexes = new Set((process.env.LIA_ASSISTANT_E2E_SCENARIOS ?? "")
    .split(",")
    .map((value) => Number(value.trim()) - 1)
    .filter((value) => Number.isInteger(value) && value >= 0 && value < scenarios.length));
  const selectedScenarios = scenarios
    .map((scenario, index) => ({ scenario, index }))
    .filter(({ index }) => !selectedIndexes.size || selectedIndexes.has(index));

  try {
    for (const { scenario, index } of selectedScenarios) {
      const marker = `assistant-e2e-${Date.now()}-${index}`;
      const user = await prisma.user.create({ data: { whatsappId: marker, phone: marker, name: "Pessoa Teste", onboardingCompletedAt: new Date(), timezone } });
      try {
        await scenario.run({ userId: user.id, ai, tools, prisma, reminders });
        results.push({ name: scenario.name, status: "PASS" });
        console.log(`PASS ${index + 1}/${scenarios.length} — ${scenario.name}`);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        results.push({ name: scenario.name, status: "FAIL", error: message });
        console.log(`FAIL ${index + 1}/${scenarios.length} — ${scenario.name}: ${message}`);
        const [messages, logs, appointments, confirmations] = await Promise.all([
          prisma.conversationMessage.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { role: true, content: true } }),
          prisma.actionLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { action: true, status: true, input: true, output: true } }),
          prisma.appointment.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { title: true, startAt: true, endAt: true, status: true } }),
          prisma.confirmation.findMany({ where: { userId: user.id }, orderBy: { createdAt: "asc" }, select: { action: true, input: true, status: true } }),
        ]);
        console.log(JSON.stringify({ messages, logs, appointments, confirmations }, null, 2));
      } finally {
        const reminders = await prisma.reminder.findMany({ where: { userId: user.id }, select: { id: true } });
        await Promise.all(reminders.map((reminder) => reminderQueue.cancel(reminder.id).catch(() => undefined)));
        await prisma.user.delete({ where: { id: user.id } });
      }
    }
  } finally {
    await app.close();
    await cleanup();
  }

  const failed = results.filter((result) => result.status === "FAIL");
  console.log(JSON.stringify({ total: results.length, passed: results.length - failed.length, failed }, null, 2));
  if (failed.length) process.exitCode = 1;
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
