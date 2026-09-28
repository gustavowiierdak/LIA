import { BadRequestException, Body, Controller, Get, HttpCode, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { PortalAuthService } from "./portal-auth.service";
import { PortalRequest, PortalAuthGuard, PortalSubscriptionGuard } from "./portal-auth.guard";
import { BillingService } from "./billing.service";
import { PortalService } from "./portal.service";
import { PortalAuthRateLimitService } from "./portal-auth-rate-limit.service";

const devLoginSchema = z.object({ identifier: z.string().trim().min(8).max(30) });
const redeemSchema = z.object({ token: z.string().trim().min(20).max(200) });
const preferencesSchema = z.object({
  timezone: z.string().trim().min(3).max(80),
  reminderAdvanceMinutes: z.number().int().min(0).max(1440),
});
const registerSchema = z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(200), password: z.string().min(10).max(72).refine((value) => Buffer.byteLength(value, "utf8") <= 72), timezone: z.string().trim().min(3).max(80) });
const loginSchema = z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(100) });
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestException("Revise os campos informados. Use um e-mail válido e senha com pelo menos 10 caracteres no cadastro.");
  return result.data;
}

@Controller("portal")
export class PortalController {
  constructor(private readonly auth: PortalAuthService, private readonly rateLimit: PortalAuthRateLimitService, private readonly portal: PortalService, private readonly billing: BillingService) {}

  @Get("billing")
  @UseGuards(PortalAuthGuard)
  billingStatus(@Req() request: PortalRequest) { return this.billing.status(request.portalUser!.id); }

  @Post("billing/checkout")
  @UseGuards(PortalAuthGuard)
  async checkout(@Req() request: PortalRequest) {
    await this.rateLimit.consume("link", `checkout:${request.portalUser!.id}`);
    return this.billing.checkout(request.portalUser!.id);
  }

  @Post("billing/manage")
  @UseGuards(PortalAuthGuard)
  manage(@Req() request: PortalRequest) { return this.billing.manage(request.portalUser!.id); }

  @Post("account/telegram-link")
  @UseGuards(PortalAuthGuard, PortalSubscriptionGuard)
  telegramLink(@Req() request: PortalRequest) { return this.auth.telegramLink(request.portalUser!.id); }

  @Post("auth/dev-login")
  @HttpCode(200)
  devLogin(@Body() body: unknown) { return this.auth.devLogin(devLoginSchema.parse(body).identifier); }

  @Post("auth/redeem")
  @HttpCode(200)
  redeem(@Body() body: unknown) { return this.auth.redeemAccessLink(redeemSchema.parse(body).token); }

  @Post("auth/register")
  async register(@Req() request: PortalRequest, @Body() body: unknown) {
    const input = parse(registerSchema, body);
    await this.rateLimit.consume("global", `register:${request.ip}`);
    await this.rateLimit.consume("register", input.email);
    return this.auth.register(input);
  }

  @Post("auth/login")
  @HttpCode(200)
  async login(@Req() request: PortalRequest, @Body() body: unknown) {
    const input = parse(loginSchema, body);
    const key = input.email;
    await this.rateLimit.consume("global", `login:${request.ip}`);
    await this.rateLimit.consume("login", key);
    const result = await this.auth.login(input.email, input.password);
    await this.rateLimit.reset("login", key);
    return result;
  }

  @Get("account")
  @UseGuards(PortalAuthGuard)
  account(@Req() request: PortalRequest) { return this.auth.account(request.portalUser!.id); }

  @Post("account/link-code")
  @UseGuards(PortalAuthGuard)
  linkCode(@Req() request: PortalRequest) { return this.auth.createChannelLinkCode(request.portalUser!.id); }

  @Get("dashboard")
  @UseGuards(PortalAuthGuard, PortalSubscriptionGuard)
  dashboard(@Req() request: PortalRequest) { return this.portal.dashboard(request.portalUser!.id); }

  @Patch("preferences")
  @UseGuards(PortalAuthGuard, PortalSubscriptionGuard)
  updatePreferences(@Req() request: PortalRequest, @Body() body: unknown) {
    return this.portal.updatePreferences(request.portalUser!.id, preferencesSchema.parse(body));
  }
}
