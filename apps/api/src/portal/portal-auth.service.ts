import { ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import { JwtService } from "@nestjs/jwt";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class PortalAuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async devLogin(identifier: string) {
    if (process.env.PORTAL_DEV_LOGIN !== "true") throw new ForbiddenException("Login pessoal de desenvolvimento desativado.");
    const normalized = identifier.replace(/\D/g, "");
    const user = await this.prisma.user.findFirst({ where: { OR: [{ whatsappId: identifier }, { whatsappId: normalized }, { phone: identifier }, { phone: normalized }] }, select: { id: true, name: true, phone: true, timezone: true } });
    if (!user) throw new UnauthorizedException("Não encontrei esse número no WhatsApp.");
    const accessToken = await this.jwt.signAsync({ sub: user.id, type: "portal" }, { expiresIn: "7d" });
    return { accessToken, user };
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
      const candidate = await tx.portalAccessToken.findFirst({ where: { tokenHash: this.hash(token), usedAt: null, expiresAt: { gt: now } }, include: { user: { select: { id: true, name: true, phone: true, timezone: true } } } });
      if (!candidate) return null;
      const claimed = await tx.portalAccessToken.updateMany({ where: { id: candidate.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
      return claimed.count === 1 ? candidate : null;
    });
    if (!record) throw new UnauthorizedException("Este link expirou ou já foi utilizado.");
    const accessToken = await this.jwt.signAsync({ sub: record.user.id, type: "portal" }, { expiresIn: "7d" });
    return { accessToken, user: record.user };
  }

  private hash(value: string) { return createHash("sha256").update(value).digest("hex"); }
}
