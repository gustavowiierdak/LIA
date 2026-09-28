import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";
import { PortalAuthService } from "./portal-auth.service";

export type PortalRequest = Request & { portalUser?: { id: string } };

@Injectable()
export class PortalAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly auth: PortalAuthService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<PortalRequest>();
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, "");
    if (!token) throw new UnauthorizedException("Sessão pessoal ausente.");
    let payload: { sub: string; type?: string };
    try {
      payload = await this.jwt.verifyAsync<{ sub: string; type?: string }>(token);
    } catch {
      throw new UnauthorizedException("Sessão pessoal inválida.");
    }
    if (payload.type !== "portal") throw new UnauthorizedException("Sessão pessoal inválida.");
    if (!(await this.auth.canUsePortal(payload.sub))) throw new ForbiddenException("Sua conta está temporariamente indisponível.");
    request.portalUser = { id: payload.sub };
    return true;
  }
}

@Injectable()
export class PortalSubscriptionGuard implements CanActivate {
  constructor(private readonly auth: PortalAuthService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<PortalRequest>();
    if (!request.portalUser || !(await this.auth.canUseAssistant(request.portalUser.id))) {
      throw new ForbiddenException("Ative sua assinatura para acessar o painel e a assistente.");
    }
    return true;
  }
}
