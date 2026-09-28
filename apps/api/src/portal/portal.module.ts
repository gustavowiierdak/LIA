import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PortalAuthGuard, PortalSubscriptionGuard } from "./portal-auth.guard";
import { ConfigurationModule } from "../configuration/configuration.module";
import { BillingService, BillingWebhookController } from "./billing.service";
import { PortalAuthService } from "./portal-auth.service";
import { PortalController } from "./portal.controller";
import { PortalService } from "./portal.service";
import { PortalAuthRateLimitService } from "./portal-auth-rate-limit.service";

@Module({ imports: [AuthModule, ConfigurationModule], controllers: [PortalController, BillingWebhookController], providers: [BillingService, PortalAuthGuard, PortalSubscriptionGuard, PortalAuthService, PortalAuthRateLimitService, PortalService], exports: [PortalAuthService, PortalService] })
export class PortalModule {}
