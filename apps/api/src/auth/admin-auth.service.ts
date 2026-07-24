import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcrypt";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AdminAuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async login(email: string, password: string) {
    const admin = await this.prisma.adminUser.findUnique({ where: { email } });
    if (!admin || !admin.isActive || !(await bcrypt.compare(password, admin.passwordHash))) {
      throw new UnauthorizedException("E-mail ou senha inválidos.");
    }
    const accessToken = await this.jwt.signAsync({ sub: admin.id, role: admin.role, email: admin.email });
    return { accessToken, admin: { id: admin.id, name: admin.name, email: admin.email, role: admin.role } };
  }
}
