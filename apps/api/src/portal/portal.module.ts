import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PortalAuthGuard } from "./portal-auth.guard";
import { PortalAuthService } from "./portal-auth.service";
import { PortalController } from "./portal.controller";
import { PortalService } from "./portal.service";

@Module({ imports: [AuthModule], controllers: [PortalController], providers: [PortalAuthGuard, PortalAuthService, PortalService], exports: [PortalAuthService, PortalService] })
export class PortalModule {}
