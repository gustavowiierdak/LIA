import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class AdminAuditService {
  constructor(private readonly prisma: PrismaService) {}

  record(adminUserId: string, action: string, targetUserId?: string, metadata?: object) {
    return this.prisma.adminAuditLog.create({ data: { adminUserId, targetUserId, action, metadata } });
  }
}
