import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AdminAuthController } from "./admin-auth.controller";
import { AdminAuthGuard } from "./admin-auth.guard";
import { AdminAuthService } from "./admin-auth.service";
import { AdminRolesGuard } from "./admin-roles.guard";

@Module({
  imports: [JwtModule.register({ secret: process.env.JWT_SECRET ?? "development-only-secret", signOptions: { expiresIn: "8h" } })],
  controllers: [AdminAuthController],
  providers: [AdminAuthService, AdminAuthGuard, AdminRolesGuard],
  exports: [JwtModule, AdminAuthGuard, AdminRolesGuard],
})
export class AuthModule {}
