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

@Module({ imports: [AppointmentsModule, TasksModule, RemindersModule, PortalModule, MemoryModule, ConfigurationModule], providers: [AiToolsService, RoutineWorkflowService, AiOrchestratorService], exports: [AiToolsService, AiOrchestratorService] })
export class AiModule {}
