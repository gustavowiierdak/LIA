import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AdminRole } from "@assessor/database/generated";
import { ADMIN_ROLES_KEY } from "./admin-user.decorator";
import type { AdminRequest } from "./admin-auth.guard";

@Injectable()
export class AdminRolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext) {
    const roles = this.reflector.getAllAndOverride<AdminRole[]>(ADMIN_ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (!roles?.length) return true;
    const request = context.switchToHttp().getRequest<AdminRequest>();
    if (!request.admin || !roles.includes(request.admin.role as AdminRole)) throw new ForbiddenException("Permissão insuficiente.");
    return true;
  }
}
