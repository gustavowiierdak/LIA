import { Body, Controller, Get, HttpCode, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { PortalAuthService } from "./portal-auth.service";
import { PortalRequest, PortalAuthGuard } from "./portal-auth.guard";
import { PortalService } from "./portal.service";

const devLoginSchema = z.object({ identifier: z.string().trim().min(8).max(30) });
const redeemSchema = z.object({ token: z.string().trim().min(20).max(200) });
const preferencesSchema = z.object({
  timezone: z.string().trim().min(3).max(80),
  reminderAdvanceMinutes: z.number().int().min(0).max(1440),
});

@Controller("portal")
export class PortalController {
  constructor(private readonly auth: PortalAuthService, private readonly portal: PortalService) {}

  @Post("auth/dev-login")
  @HttpCode(200)
  devLogin(@Body() body: unknown) { return this.auth.devLogin(devLoginSchema.parse(body).identifier); }

  @Post("auth/redeem")
  @HttpCode(200)
  redeem(@Body() body: unknown) { return this.auth.redeemAccessLink(redeemSchema.parse(body).token); }

  @Get("dashboard")
  @UseGuards(PortalAuthGuard)
  dashboard(@Req() request: PortalRequest) { return this.portal.dashboard(request.portalUser!.id); }

  @Patch("preferences")
  @UseGuards(PortalAuthGuard)
  updatePreferences(@Req() request: PortalRequest, @Body() body: unknown) {
    return this.portal.updatePreferences(request.portalUser!.id, preferencesSchema.parse(body));
  }
}
