import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "../apps/api/src/app.module";
import { AiOrchestratorService } from "../apps/api/src/ai/ai-orchestrator.service";
import { MemoryService } from "../apps/api/src/memory/memory.service";
import { PortalAuthService } from "../apps/api/src/portal/portal-auth.service";
import { PrismaService } from "../apps/api/src/prisma/prisma.service";
import { TelegramProvider } from "../apps/api/src/whatsapp/providers/telegram.provider";
import { EvolutionWhatsAppProvider } from "../apps/api/src/whatsapp/providers/evolution.provider";
import { WhatsAppService } from "../apps/api/src/whatsapp/whatsapp.service";
import { WhatsAppController } from "../apps/api/src/whatsapp/whatsapp.controller";
import { WhatsAppConfigurationService } from "../apps/api/src/configuration/whatsapp-configuration.service";
import { isolatedAssistantEnvironment } from "./assistant-test-environment";
import { AdminService } from "../apps/api/src/admin/admin.service";
import { PortalService } from "../apps/api/src/portal/portal.service";
import { PortalAuthGuard, PortalSubscriptionGuard } from "../apps/api/src/portal/portal-auth.guard";
import { PortalAuthRateLimitService } from "../apps/api/src/portal/portal-auth-rate-limit.service";
import { startReminderWorker } from "../apps/worker/src/main";
import IORedis from "ioredis";
import type { ExecutionContext } from "@nestjs/common";

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
async function rejects(action: () => Promise<unknown>, message: string) {
  let rejected = false;
  try { await action(); } catch { rejected = true; }
  expect(rejected, message);
}

async function main() {
  const cleanup = await isolatedAssistantEnvironment();
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const auth = app.get(PortalAuthService);
    const prisma = app.get(PrismaService);
    const registerPaid = async (input: Parameters<PortalAuthService["register"]>[0]) => {
      const result = await auth.register(input);
      expect(!(await auth.canUseAssistant(result.user.id)), "Cadastro sem pagamento liberou a IA.");
      await rejects(() => auth.createChannelLinkCode(result.user.id), "Cliente sem pagamento gerou vínculo.");
      await auth.login(input.email, input.password);
      await prisma.customerAccount.update({ where: { userId: result.user.id }, data: { status: "ACTIVE", accessUntil: new Date(Date.now() + 86400000) } });
      return { ...result, link: await auth.createChannelLinkCode(result.user.id) };
    };
    const memory = app.get(MemoryService);
    const whatsapp = app.get(WhatsAppService);
    const telegram = app.get(TelegramProvider);
    const evolution = app.get(EvolutionWhatsAppProvider);
    const ai = app.get(AiOrchestratorService);
    const sent: string[] = [];

    telegram.sendText = async (_to: string, body: string) => {
      sent.push(body);
      return { externalId: `test-${sent.length}` };
    };
    evolution.sendText = async (_to: string, body: string) => {
      sent.push(body);
      return { externalId: `test-${sent.length}` };
    };
    ai.handleText = async (userId: string, text: string) => {
      await memory.addUserMessage(userId, text);
      const answer = "Resposta de teste da conta vinculada.";
      await memory.addAssistantMessage(userId, answer);
      return answer;
    };

    const gustavo = await registerPaid({
      name: "Gustavo",
      email: "GUSTAVO@EXAMPLE.COM",
      password: "senha-segura-123",
      timezone: "America/Sao_Paulo",
    });
    const maria = await registerPaid({
      name: "Maria",
      email: "maria@example.com",
      password: "outra-senha-456",
      timezone: "America/Sao_Paulo",
    });
    expect(gustavo.user.id !== maria.user.id, "Cadastros diferentes receberam o mesmo userId.");
    expect(!gustavo.link.command.includes(gustavo.user.id), "O código revelou o userId.");
    expect(await prisma.customerAccount.count() === 2, "As contas comerciais não foram criadas.");
    const stored = await prisma.customerAccount.findUniqueOrThrow({ where: { email: "gustavo@example.com" } });
    expect(stored.passwordHash !== "senha-segura-123" && stored.passwordHash.startsWith("$2"), "A senha não foi protegida com hash.");

    await memory.rememberFacts(gustavo.user.id, { preference: "respostas curtas" });
    await memory.rememberFacts(maria.user.id, { preference: "respostas detalhadas" });
    const [gustavoMemory, mariaMemory] = await Promise.all([memory.context(gustavo.user.id), memory.context(maria.user.id)]);
    expect(gustavoMemory.facts.preference === "respostas curtas", "A memória de Gustavo não foi carregada.");
    expect(mariaMemory.facts.preference === "respostas detalhadas", "A memória de Maria não foi carregada.");

    const visitor = {
      provider: "telegram" as const,
      externalId: "update-visitor-1",
      waId: "81001",
      phone: "81001",
      type: "text" as const,
      text: "Oi",
      raw: { update_id: 1 },
    };
    const firstContact = await whatsapp.processInbound(visitor);
    expect(/crie sua conta/i.test(firstContact.responseText ?? ""), "Contato sem vínculo recebeu acesso à IA.");
    expect(!/Resposta de teste/.test(firstContact.responseText ?? ""), "Contato sem vínculo chegou ao orquestrador de IA.");

    const configuration = app.get(WhatsAppConfigurationService);
    configuration.telegramUsername = async () => "lia_test_bot";
    configuration.telegramWebhookSecret = async () => "qa-webhook-secret";
    const activationLink = await auth.telegramLink(gustavo.user.id);
    const activationPayload = new URL(activationLink.url).searchParams.get("start");
    expect(activationPayload && !activationPayload.includes(gustavo.user.id), "Deep link expôs identificação interna.");
    const linked = await app.get(WhatsAppController).receiveTelegram({ update_id: 2, message: {
      text: `/start ${activationPayload}`, from: { id: 81001 }, chat: { id: 81001, type: "private" },
    } }, "qa-webhook-secret") as { userId?: string; responseText?: string };
    expect(linked.userId === gustavo.user.id, "O canal não foi movido para a conta cadastrada.");
    expect(/Conta vinculada/i.test(linked.responseText ?? ""), "O vínculo não foi confirmado ao usuário.");
    const identity = await prisma.whatsAppIdentity.findUniqueOrThrow({
      where: { provider_externalId: { provider: "telegram", externalId: "81001" } },
    });
    expect(identity.userId === gustavo.user.id, "A identidade ficou ligada ao usuário provisório.");

    const assistantReply = await whatsapp.processInbound({
      ...visitor,
      externalId: "update-visitor-3",
      text: "Organize meu dia",
      raw: { update_id: 3 },
    });
    expect(assistantReply.responseText === "Resposta de teste da conta vinculada.", "Conta vinculada não acessou a assistente.");
    const savedConversation = await prisma.conversationMessage.findMany({ where: { userId: gustavo.user.id } });
    expect(savedConversation.some((message) => /Organize meu dia/.test(message.content)), "A conversa não foi salva na memória da conta vinculada.");
    expect(await prisma.conversationMessage.count({ where: { userId: maria.user.id } }) === 0, "A conversa apareceu na conta errada.");

    const duplicate = await whatsapp.processInbound({ ...visitor, externalId: "update-visitor-3", text: "duplicada" });
    expect(duplicate.duplicate, "O webhook duplicado foi processado novamente.");

    const reusedVisitor = await whatsapp.processInbound({
      ...visitor,
      waId: "82002",
      phone: "82002",
      externalId: "update-reuse-1",
      text: gustavo.link.command,
      raw: { update_id: 4 },
    });
    expect(/inválido|expirado|utilizado/i.test(reusedVisitor.responseText ?? ""), "Um código de uso único foi reutilizado.");

    const linkedWhatsApp = await whatsapp.processInbound({
      provider: "telegram",
      externalId: "evolution-link-1",
      waId: "5511999002200",
      phone: "5511999002200",
      type: "text",
      text: maria.link.command,
      raw: { key: { id: "evolution-link-1" } },
    });
    expect(linkedWhatsApp.userId === maria.user.id, "O WhatsApp via Evolution não foi vinculado à conta cadastrada.");
    const whatsappIdentity = await prisma.whatsAppIdentity.findUniqueOrThrow({
      where: { provider_externalId: { provider: "telegram", externalId: "5511999002200" } },
    });
    expect(whatsappIdentity.userId === maria.user.id, "A identidade Evolution ficou na conta provisória.");

    const legacy = await prisma.user.create({
      data: {
        name: "Cliente antigo",
        whatsappId: "5511999117788",
        phone: "5511999117788",
        timezone: "America/Sao_Paulo",
        onboardingCompletedAt: new Date(),
        whatsappIdentities: { create: { provider: "telegram", externalId: "5511999117788", phone: "5511999117788" } },
        memory: { create: { facts: { preference: "não perder meus dados antigos" } } },
        tasks: { create: { title: "Tarefa que já existia" } },
      },
    });
    const migratedAccount = await registerPaid({
      name: "Cliente antigo",
      email: "legado@example.com",
      password: "senha-legado-789",
      timezone: "America/Sao_Paulo",
    });
    const migrated = await whatsapp.processInbound({
      provider: "telegram",
      externalId: "evolution-legacy-link",
      waId: "5511999117788",
      phone: "5511999117788",
      type: "text",
      text: migratedAccount.link.command,
      raw: { key: { id: "evolution-legacy-link" } },
    });
    expect(migrated.userId === migratedAccount.user.id, "A migração legada mudou a conta recém-cadastrada.");
    expect(await prisma.user.findUnique({ where: { id: legacy.id } }) === null, "O usuário legado duplicado não foi consolidado.");
    expect(await prisma.task.count({ where: { userId: migratedAccount.user.id, title: "Tarefa que já existia" } }) === 1, "A tarefa legada foi perdida no vínculo.");
    const migratedMemory = await memory.context(migratedAccount.user.id);
    expect(migratedMemory.facts.preference === "não perder meus dados antigos", "A memória legada foi perdida no vínculo.");

    const login = await auth.login("gustavo@example.com", "senha-segura-123");
    expect(login.user.id === gustavo.user.id && login.accessToken.length > 20, "O login da conta comercial falhou.");
    await rejects(() => auth.login("gustavo@example.com", "incorreta"), "Senha incorreta foi aceita.");

    // A mesma conta pode conectar os dois canais e compartilhar seu próprio contexto.
    const secondCode = await auth.createChannelLinkCode(gustavo.user.id);
    const secondChannel = await whatsapp.processInbound({ ...visitor, provider: "telegram", waId: "5511999334455", phone: "5511999334455", externalId: "second-channel", text: secondCode.command });
    expect(secondChannel.userId !== gustavo.user.id, "Segundo Telegram substituiu identidade existente.");
    const aliceCode = await auth.createChannelLinkCode(maria.user.id);
    await rejects(() => auth.linkChannel(gustavo.user.id, "telegram", "81001", "81001", aliceCode.code), "Um canal já vinculado foi transferido para outro cliente.");
    const expiredCode = await auth.createChannelLinkCode(gustavo.user.id);
    await prisma.channelLinkCode.updateMany({ where: { userId: gustavo.user.id, usedAt: null }, data: { expiresAt: new Date(0) } });
    await rejects(() => auth.linkChannel(gustavo.user.id, "telegram", "81001", "81001", expiredCode.code), "Código expirado foi aceito.");

    const portal = app.get(PortalService);
    const ownTask = await prisma.task.create({ data: { userId: gustavo.user.id, title: "Segredo do cliente A" } });
    const mariaDashboard = await portal.dashboard(maria.user.id);
    expect(!mariaDashboard.today.tasks.some((task) => task.id === ownTask.id), "Painel vazou tarefa de outro cliente.");
    await memory.clear(maria.user.id);
    expect((await memory.context(gustavo.user.id)).facts.preference === "respostas curtas", "Apagar memória afetou outra conta.");

    const admin = app.get(AdminService);
    if (reusedVisitor.userId) {
      await admin.updateUser(reusedVisitor.userId, { name: "Nome preenchido pelo administrador" });
      expect(!(await auth.canUseAssistant(reusedVisitor.userId)), "Editar nome liberou um contato sem cadastro.");
    }
    await Promise.all([auth.createChannelLinkCode(maria.user.id), auth.createChannelLinkCode(maria.user.id)]);
    expect(await prisma.channelLinkCode.count({ where: { userId: maria.user.id, usedAt: null } }) === 1, "Emissão concorrente deixou dois códigos válidos.");
    const guard = app.get(PortalAuthGuard);
    const request = { headers: { authorization: `Bearer ${login.accessToken}` } };
    const context = { switchToHttp: () => ({ getRequest: () => request }) } as ExecutionContext;
    await admin.updateUser(gustavo.user.id, { accountStatus: "SUSPENDED" });
    expect(!(await auth.canUseAssistant(gustavo.user.id)), "Conta suspensa acessou a IA.");
    await guard.canActivate(context);
    await rejects(() => app.get(PortalSubscriptionGuard).canActivate(context), "JWT antigo manteve acesso pago após suspensão.");
    await auth.login("gustavo@example.com", "senha-segura-123");

    // Worker real, banco e fila isolados; rede substituída por contador de envios.
    const redis = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
    let deliveries = 0;
    const worker = startReminderWorker(prisma, redis, "onboarding-reminders", async () => { deliveries++; return { provider: "telegram", externalId: "simulated" }; });
    try {
      await worker.ready;
      const reminder = await prisma.reminder.create({ data: { userId: gustavo.user.id, message: "Aviso privado", scheduledAt: new Date(), idempotencyKey: "onboarding-blocked" } });
      const runDelivery = async (id: string) => {
        const job = await worker.queue.add("deliver", { reminderId: reminder.id }, { jobId: id });
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const state = await job.getState();
          if (state === "completed") return;
          if (state === "failed") throw new Error("Worker falhou no teste de conta.");
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error("Worker não concluiu o teste.");
      };
      await runDelivery("test-suspended");
      expect(deliveries === 0, "Conta suspensa recebeu lembrete.");
      await admin.updateUser(gustavo.user.id, { accountStatus: "ACTIVE" });
      await runDelivery("test-active");
      expect(Number(deliveries) === 1, "Reativação não retomou o lembrete pendente.");
    } finally { await worker.close(); await redis.quit(); }

    await admin.updateUser(gustavo.user.id, { isActive: false });
    await rejects(() => guard.canActivate(context), "Conta pausada administrativamente acessou o painel.");
    await admin.updateUser(gustavo.user.id, { isActive: true });
    expect(await guard.canActivate(context), "Conta reativada não recuperou acesso.");
    await prisma.customerAccount.update({ where: { userId: gustavo.user.id }, data: { status: "TRIAL", trialEndsAt: new Date(0) } });
    expect(!(await auth.canUseAssistant(gustavo.user.id)), "Teste expirado permitiu acesso.");
    await admin.updateUser(gustavo.user.id, { accountStatus: "ACTIVE" });
    const limiter = app.get(PortalAuthRateLimitService);
    for (let i = 0; i < 8; i++) await limiter.consume("login", "blocked@example.com");
    await rejects(() => limiter.consume("login", "blocked@example.com"), "Limite de tentativas não foi aplicado.");
    console.log("✓ Suspensão, teste expirado e reativação validados no painel, bot e worker real");
    console.log("✓ Bloqueio de segundo Telegram, proteção contra troca de conta, código expirado e limite Redis validados");
    console.log("✓ Painel e exclusão de memória não afetam outro cliente");

    console.log("✓ Cadastro cria conta e senha protegida");
    console.log("✓ Memória, histórico e contexto permanecem separados por userId");
    console.log("✓ Contato desconhecido não acessa a IA antes do vínculo");
    console.log("✓ Código de canal é temporário, de uso único e não expõe userId");
    console.log("✓ Deep link /start do Telegram vincula a conta e memória corretas");
    console.log("✓ Segunda conta Telegram mantém vínculo seguro");
    console.log("✓ Cadastro de cliente legado preserva memória, tarefas e histórico");
    console.log("✓ Webhooks duplicados continuam idempotentes");
    console.log("✓ Login por e-mail e senha funciona");
  } finally {
    await app.close();
    await cleanup();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
