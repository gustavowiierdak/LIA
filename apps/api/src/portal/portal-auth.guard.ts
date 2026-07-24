import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";

export type PortalRequest = Request & { portalUser?: { id: string } };

@Injectable()
export class PortalAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<PortalRequest>();
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, "");
    if (!token) throw new UnauthorizedException("Sessão pessoal ausente.");
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; type?: string }>(token);
      if (payload.type !== "portal") throw new UnauthorizedException("Sessão pessoal inválida.");
      request.portalUser = { id: payload.sub };
      return true;
    } catch {
      throw new UnauthorizedException("Sessão pessoal inválida.");
    }
  }
}
