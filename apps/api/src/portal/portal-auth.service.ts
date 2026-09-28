import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { createHmac, randomBytes, randomUUID } from "crypto";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcrypt";
import { Prisma } from "@assessor/database/generated";
import { customerAccessAllowed } from "@assessor/contracts";
import { PrismaService } from "../prisma/prisma.service";
import { PortalAuthRateLimitService } from "./portal-auth-rate-limit.service";
import { WhatsAppConfigurationService } from "../configuration/whatsapp-configuration.service";

@Injectable()
export class PortalAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly rateLimit: PortalAuthRateLimitService,
    private readonly channels: WhatsAppConfigurationService,
  ) {}

  async register(input: { name: string; email: string; password: string; timezone: string }) {
    this.assertTimezone(input.timezone);
    const email = input.email.trim().toLowerCase();
    const existing = await this.prisma.customerAccount.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw new ConflictException("Este e-mail já possui uma conta.");

    const id = randomUUID();
    const name = input.name.trim();
    const user = await this.prisma.user.create({
      data: {
        id,
        name,
        whatsappId: `account:${id}`,
        phone: `account:${id}`,
        timezone: input.timezone,
        onboardingCompletedAt: new Date(),
        customerAccount: {
          create: {
            email,
            passwordHash: await bcrypt.hash(input.password, 12),
            status: "PENDING_PAYMENT",
            paymentRequired: true,
          },
        },
        memory: { create: { facts: { name } } },
      },
      select: { id: true, name: true, phone: true, timezone: true },
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("Este e-mail já possui uma conta.");
      throw error;
    });
    return this.session(user);
  }

  async login(emailInput: string, password: string) {
    const email = emailInput.trim().toLowerCase();
    const account = await this.prisma.customerAccount.findUnique({
      where: { email },
      include: { user: { select: { id: true, name: true, phone: true, timezone: true, isActive: true } } },
    });
    if (!account || !(await bcrypt.compare(password, account.passwordHash))) {
      throw new UnauthorizedException("E-mail ou senha inválidos.");
    }
    if (!account.user.isActive) throw new ForbiddenException("Seu acesso está pausado. Fale com o suporte da LIA.");
    await this.prisma.customerAccount.update({ where: { id: account.id }, data: { lastLoginAt: new Date() } });
    return this.session(account.user);
  }

  async devLogin(identifier: string) {
    if (process.env.NODE_ENV === "production" || process.env.PORTAL_DEV_LOGIN !== "true") {
      throw new ForbiddenException("Login pessoal de desenvolvimento desativado.");
    }
    const normalized = identifier.replace(/\D/g, "");
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [
          { whatsappId: identifier },
          { whatsappId: normalized },
          { phone: identifier },
          { phone: normalized },
        ],
      },
      select: { id: true, name: true, phone: true, timezone: true },
    });
    if (!user) throw new UnauthorizedException("Não encontrei esse número no WhatsApp.");
    return this.session(user);
  }

  async createAccessLink(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new UnauthorizedException("Usuário não encontrado.");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    await this.prisma.portalAccessToken.create({ data: { userId, tokenHash: this.hash(token), expiresAt } });
    const baseUrl = process.env.PORTAL_PUBLIC_URL ?? process.env.WEB_URL ?? "http://localhost:3000";
    return { url: `${baseUrl.replace(/\/$/, "")}/app/access?token=${encodeURIComponent(token)}`, expiresAt };
  }

  async redeemAccessLink(token: string) {
    const now = new Date();
    const record = await this.prisma.$transaction(async (tx) => {
      const candidate = await tx.portalAccessToken.findFirst({
        where: { tokenHash: this.hash(token), usedAt: null, expiresAt: { gt: now } },
        include: { user: { select: { id: true, name: true, phone: true, timezone: true } } },
      });
      if (!candidate) return null;
      const claimed = await tx.portalAccessToken.updateMany({
        where: { id: candidate.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      return claimed.count === 1 ? candidate : null;
    });
    if (!record) throw new UnauthorizedException("Este link expirou ou já foi utilizado.");
    return this.session(record.user);
  }

  async account(userId: string) {
    const account = await this.prisma.customerAccount.findUnique({
      where: { userId },
      select: { email: true, status: true, trialEndsAt: true, emailVerifiedAt: true, paymentRequired: true, accessUntil: true },
    });
    if (!account) throw new UnauthorizedException("Conta comercial não encontrada.");
    const identities = await this.prisma.whatsAppIdentity.findMany({
      where: { userId },
      select: { provider: true, phone: true, verifiedAt: true },
      orderBy: { verifiedAt: "desc" },
    });
    return { ...account, allowed: await this.canUseAssistant(userId), linked: identities.some((identity) => identity.provider === "telegram"), identities };
  }

  async canUsePortal(userId: string) {
    return Boolean(await this.prisma.user.findFirst({ where: { id: userId, isActive: true }, select: { id: true } }));
  }

  async telegramLink(userId: string) {
    const username = await this.channels.telegramUsername();
    const link = await this.createChannelLinkCode(userId);
    return { url: `https://t.me/${username}?start=lia_${this.normalizeCode(link.code)}`, expiresAt: link.expiresAt };
  }

  async createChannelLinkCode(userId: string) {
    const account = await this.prisma.customerAccount.findUnique({ where: { userId } });
    if (!account) throw new UnauthorizedException("Conta comercial não encontrada.");
    this.assertAccountAvailable(account);

    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = randomBytes(12);
    const raw = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
    const code = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    await this.prisma.$transaction(async (tx) => {
      // Serializa a emissão de códigos da mesma conta entre processos.
      await tx.user.update({ where: { id: userId }, data: { updatedAt: new Date() } });
      await tx.channelLinkCode.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.channelLinkCode.create({ data: { userId, codeHash: this.hash(this.normalizeCode(code)), expiresAt } });
    });
    return { code, expiresAt, command: `VINCULAR ${code}` };
  }

  async linkChannel(sourceUserId: string, provider: string, externalId: string, phone: string, codeInput: string) {
    if (provider !== "telegram") throw new BadRequestException("Novos vínculos estão disponíveis somente pelo Telegram.");
    await this.rateLimit.consume("link", `${provider}:${externalId}`);
    const code = this.normalizeCode(codeInput);
    if (!/^[A-Z2-9]{12}$/.test(code)) {
      throw new BadRequestException("Código de vínculo inválido. Gere um novo código na sua conta.");
    }

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const record = await tx.channelLinkCode.findFirst({
        where: { codeHash: this.hash(code), usedAt: null, expiresAt: { gt: now } },
        include: { user: { include: { customerAccount: true } } },
      });
      if (!record?.user.customerAccount) {
        throw new BadRequestException("Código inválido ou expirado. Gere um novo código na sua conta.");
      }
      this.assertAccountAvailable(record.user.customerAccount);
      if (!record.user.isActive) throw new ForbiddenException("Esta conta está pausada. Fale com o suporte da LIA.");

      const targetUserId = record.userId;
      const source = await tx.user.findUnique({ where: { id: sourceUserId }, include: { customerAccount: true } });
      if (!source) throw new UnauthorizedException("Contato não encontrado.");
      if (!source.isActive) throw new ForbiddenException("Este contato está pausado. Fale com o suporte da LIA.");
      if (source.customerAccount && source.id !== targetUserId) {
        throw new ConflictException("Este canal já está ligado a outra conta.");
      }

      const identity = await tx.whatsAppIdentity.findUnique({
        where: { provider_externalId: { provider, externalId } },
      });
      if (!identity || identity.userId !== sourceUserId) {
        throw new UnauthorizedException("Não foi possível validar este canal.");
      }
      const targetIdentity = await tx.whatsAppIdentity.findUnique({
        where: { userId_provider: { userId: targetUserId, provider } },
      });
      if (targetIdentity && targetIdentity.externalId !== externalId) {
        throw new ConflictException(`Sua conta já possui outro ${provider === "telegram" ? "Telegram" : "WhatsApp"} vinculado.`);
      }
      const targetChannelCount = await tx.whatsAppIdentity.count({ where: { userId: targetUserId } });
      if (sourceUserId !== targetUserId && source.onboardingCompletedAt && targetChannelCount > 0) {
        throw new ConflictException("Este canal possui um histórico próprio. Fale com o suporte para unir duas contas sem perder dados.");
      }

      const claimed = await tx.channelLinkCode.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (!claimed.count) throw new BadRequestException("Este código já foi utilizado.");

      if (sourceUserId !== targetUserId) {
        await this.mergeUserData(tx, sourceUserId, targetUserId);
        const sourceIdentities = await tx.whatsAppIdentity.findMany({ where: { userId: sourceUserId } });
        for (const sourceIdentity of sourceIdentities) {
          const collision = await tx.whatsAppIdentity.findUnique({
            where: { userId_provider: { userId: targetUserId, provider: sourceIdentity.provider } },
          });
          if (collision && collision.externalId !== sourceIdentity.externalId) {
            throw new ConflictException(`A conta já possui outro canal ${sourceIdentity.provider} vinculado.`);
          }
          if (collision) await tx.whatsAppIdentity.delete({ where: { id: sourceIdentity.id } });
          else await tx.whatsAppIdentity.update({
            where: { id: sourceIdentity.id },
            data: {
              userId: targetUserId,
              phone: sourceIdentity.id === identity.id ? phone : sourceIdentity.phone,
              verifiedAt: now,
              isPrimary: true,
            },
          });
        }
        await tx.user.delete({ where: { id: sourceUserId } });
      }

      await tx.actionLog.create({ data: { userId: targetUserId, action: "channel_linked", input: { provider }, status: "SUCCESS" } });
      return tx.user.update({ where: { id: targetUserId }, data: { lastSeenAt: now, ...(provider !== "telegram" ? { phone, whatsappId: externalId } : {}) } });
    });
  }

  async assistantAccess(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { isActive: true, onboardingCompletedAt: true, customerAccount: true },
    });
    if (!user) return { allowed: false, registered: false, reason: "Usuário não encontrado." };
    if (!user.isActive) return { allowed: false, registered: Boolean(user.customerAccount), reason: "Seu acesso está pausado. Fale com o suporte da LIA." };
    if (!user.customerAccount) {
      return { allowed: Boolean(user.onboardingCompletedAt), registered: false }; // clientes legados
    }
    try {
      this.assertAccountAvailable(user.customerAccount);
      return { allowed: customerAccessAllowed(user), registered: true };
    } catch (error) {
      return {
        allowed: false,
        registered: true,
        reason: error instanceof Error ? error.message : "Sua conta está temporariamente indisponível.",
      };
    }
  }

  async canUseAssistant(userId: string) {
    return (await this.assistantAccess(userId)).allowed;
  }

  private async session(user: { id: string; name: string | null; phone: string; timezone: string }) {
    const accessToken = await this.jwt.signAsync({ sub: user.id, type: "portal" }, { expiresIn: "7d" });
    return { accessToken, user };
  }

  private async mergeUserData(tx: Prisma.TransactionClient, sourceUserId: string, targetUserId: string) {
    const [sourceMemory, targetMemory, sourcePreferences] = await Promise.all([
      tx.userMemory.findUnique({ where: { userId: sourceUserId } }),
      tx.userMemory.findUnique({ where: { userId: targetUserId } }),
      tx.userPreference.findMany({ where: { userId: sourceUserId } }),
    ]);

    if (sourceMemory) {
      const sourceFacts = this.jsonObject(sourceMemory.facts);
      const targetFacts = this.jsonObject(targetMemory?.facts);
      if (targetMemory) {
        await tx.userMemory.update({
          where: { userId: targetUserId },
          data: {
            facts: { ...sourceFacts, ...targetFacts },
            summary: [sourceMemory.summary, targetMemory.summary].filter(Boolean).join("\n").slice(-6_000),
          },
        });
      } else {
        await tx.userMemory.update({ where: { userId: sourceUserId }, data: { userId: targetUserId } });
      }
      if (targetMemory) await tx.userMemory.delete({ where: { userId: sourceUserId } });
    }

    for (const preference of sourcePreferences) {
      await tx.userPreference.upsert({
        where: { userId_key: { userId: targetUserId, key: preference.key } },
        create: { userId: targetUserId, key: preference.key, value: preference.value },
        update: { value: preference.value },
      });
    }
    if (sourcePreferences.length) await tx.userPreference.deleteMany({ where: { userId: sourceUserId } });

    await Promise.all([
      tx.appointment.updateMany({ where: { userId: sourceUserId }, data: { userId: targetUserId } }),
      tx.task.updateMany({ where: { userId: sourceUserId }, data: { userId: targetUserId } }),
      tx.reminder.updateMany({ where: { userId: sourceUserId }, data: { userId: targetUserId } }),
      tx.confirmation.updateMany({ where: { userId: sourceUserId }, data: { userId: targetUserId } }),
      tx.actionLog.updateMany({ where: { userId: sourceUserId }, data: { userId: targetUserId } }),
      tx.conversationMessage.updateMany({ where: { userId: sourceUserId }, data: { userId: targetUserId } }),
      tx.portalAccessToken.updateMany({ where: { userId: sourceUserId }, data: { userId: targetUserId } }),
      tx.channelLinkCode.updateMany({ where: { userId: sourceUserId }, data: { userId: targetUserId } }),
      tx.adminAuditLog.updateMany({ where: { targetUserId: sourceUserId }, data: { targetUserId } }),
    ]);
  }

  private assertTimezone(timezone: string) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone }).format();
    } catch {
      throw new BadRequestException("Fuso horário inválido.");
    }
  }

  private assertAccountAvailable(account: { status: string; trialEndsAt: Date | null; paymentRequired?: boolean; accessUntil?: Date | null }) {
    if (account.status === "PENDING_PAYMENT" || (account.paymentRequired && !customerAccessAllowed({ isActive: true, onboardingCompletedAt: new Date(), customerAccount: account }))) {
      throw new ForbiddenException("Ative sua assinatura no site para usar a LIA no Telegram.");
    }
    if (["SUSPENDED", "CANCELLED", "PAST_DUE"].includes(account.status)) {
      throw new ForbiddenException("Sua conta está temporariamente indisponível.");
    }
    if (account.status === "TRIAL" && (!account.trialEndsAt || account.trialEndsAt <= new Date())) {
      throw new ForbiddenException("Seu período de teste terminou.");
    }
  }

  private normalizeCode(value: string) {
    return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  private jsonObject(value: unknown) {
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, Prisma.JsonValue>
      : {};
  }

  private hash(value: string) {
    return createHmac("sha256", process.env.JWT_SECRET ?? "development-only-secret")
      .update(value)
      .digest("hex");
  }
}
