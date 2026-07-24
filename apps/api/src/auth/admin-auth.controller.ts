import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { z } from "zod";
import { AdminAuthService } from "./admin-auth.service";

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(8).max(200) });

@Controller("admin/auth")
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  @Post("login")
  @HttpCode(200)
  login(@Body() body: unknown) {
    const input = loginSchema.parse(body);
    return this.auth.login(input.email.toLowerCase(), input.password);
  }
}
