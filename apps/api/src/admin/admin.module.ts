import { Module } from "@nestjs/common";
import { AdminController } from "./admin.controller";
import { AdminUserDataController } from "./admin-user-data.controller";
import { AdminService } from "./admin.service";
import { AdminAuditService } from "./admin-audit.service";
import { AppointmentsModule } from "../appointments/appointments.module";
import { AuthModule } from "../auth/auth.module";
import { RemindersModule } from "../reminders/reminders.module";
import { TasksModule } from "../tasks/tasks.module";
import { ConfigurationModule } from "../configuration/configuration.module";

@Module({ imports: [AuthModule, AppointmentsModule, TasksModule, RemindersModule, ConfigurationModule], controllers: [AdminController, AdminUserDataController], providers: [AdminService, AdminAuditService] })
export class AdminModule {}
