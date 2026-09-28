import { Module } from "@nestjs/common";
import { AppointmentsModule } from "../appointments/appointments.module";
import { RemindersModule } from "../reminders/reminders.module";
import { TasksModule } from "../tasks/tasks.module";
import { AiToolsService } from "./ai-tools.service";
import { AiOrchestratorService } from "./ai-orchestrator.service";
import { RoutineWorkflowService } from "./routine-workflow.service";
import { PortalModule } from "../portal/portal.module";
import { MemoryModule } from "../memory/memory.module";
import { ConfigurationModule } from "../configuration/configuration.module";
import { ActionReminderWorkflowService } from "./action-reminder-workflow.service";
import { InformationRoutinesModule } from "../information-routines/information-routines.module";

@Module({ imports: [AppointmentsModule, TasksModule, RemindersModule, InformationRoutinesModule, PortalModule, MemoryModule, ConfigurationModule], providers: [AiToolsService, ActionReminderWorkflowService, RoutineWorkflowService, AiOrchestratorService], exports: [AiToolsService, AiOrchestratorService] })
export class AiModule {}
