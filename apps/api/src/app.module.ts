import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AdminModule } from "./admin/admin.module";
import { AiModule } from "./ai/ai.module";
import { AuthModule } from "./auth/auth.module";
import { HealthModule } from "./health/health.module";
import { PrismaModule } from "./prisma/prisma.module";
import { AppointmentsModule } from "./appointments/appointments.module";
import { QueuesModule } from "./queues/queues.module";
import { RemindersModule } from "./reminders/reminders.module";
import { TasksModule } from "./tasks/tasks.module";
import { WhatsAppModule } from "./whatsapp/whatsapp.module";
import { SummaryModule } from "./summaries/summary.module";
import { PortalModule } from "./portal/portal.module";

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, AuthModule, QueuesModule, AppointmentsModule, TasksModule, RemindersModule, AiModule, HealthModule, WhatsAppModule, SummaryModule, PortalModule, AdminModule],
})
export class AppModule {}
