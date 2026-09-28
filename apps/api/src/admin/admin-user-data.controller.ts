import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AdminRole } from "@assessor/database/generated";
import { AppointmentsService } from "../appointments/appointments.service";
import { AdminAuthGuard, type AdminRequest } from "../auth/admin-auth.guard";
import { AdminRolesGuard } from "../auth/admin-roles.guard";
import { AdminRoles } from "../auth/admin-user.decorator";
import { CurrentAdmin } from "../auth/current-admin.decorator";
import { RemindersService } from "../reminders/reminders.service";
import { TasksService } from "../tasks/tasks.service";
import { AdminAuditService } from "./admin-audit.service";

@Controller("admin/users/:userId")
@UseGuards(AdminAuthGuard, AdminRolesGuard)
export class AdminUserDataController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly tasks: TasksService,
    private readonly reminders: RemindersService,
    private readonly audit: AdminAuditService,
  ) {}

  @Get("appointments")
  appointmentsList(@Param("userId") userId: string, @Query("from") from?: string, @Query("to") to?: string) {
    return this.appointments.list(userId, from ? new Date(from) : undefined, to ? new Date(to) : undefined);
  }

  @Post("appointments")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async createAppointment(@Param("userId") userId: string, @Body() body: unknown, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.appointments.create(userId, body);
    await this.audit.record(admin!.id, "appointment_created_by_admin", userId, { appointmentId: result.id });
    return result;
  }

  @Patch("appointments/:appointmentId")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async updateAppointment(@Param("userId") userId: string, @Param("appointmentId") appointmentId: string, @Body() body: object, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.appointments.update(userId, { ...body, appointmentId });
    await this.audit.record(admin!.id, "appointment_updated_by_admin", userId, { appointmentId });
    return result;
  }

  @Post("appointments/:appointmentId/cancel")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async cancelAppointment(@Param("userId") userId: string, @Param("appointmentId") appointmentId: string, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.appointments.cancel(userId, appointmentId);
    await this.audit.record(admin!.id, "appointment_cancelled_by_admin", userId, { appointmentId });
    return result;
  }

  @Get("tasks")
  tasksList(@Param("userId") userId: string, @Query("status") status?: "PENDING" | "COMPLETED" | "CANCELLED") {
    return this.tasks.list(userId, status);
  }

  @Post("tasks")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async createTask(@Param("userId") userId: string, @Body() body: unknown, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.tasks.create(userId, body);
    await this.audit.record(admin!.id, "task_created_by_admin", userId, { taskId: result.id });
    return result;
  }

  @Post("tasks/:taskId/complete")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async completeTask(@Param("userId") userId: string, @Param("taskId") taskId: string, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.tasks.complete(userId, taskId);
    await this.audit.record(admin!.id, "task_completed_by_admin", userId, { taskId });
    return result;
  }

  @Delete("tasks/:taskId")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async deleteTask(@Param("userId") userId: string, @Param("taskId") taskId: string, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.tasks.delete(userId, taskId);
    await this.audit.record(admin!.id, "task_deleted_by_admin", userId, { taskId });
    return result;
  }

  @Get("reminders")
  remindersList(@Param("userId") userId: string) { return this.reminders.list(userId); }

  @Post("reminders")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async createReminder(@Param("userId") userId: string, @Body() body: unknown, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.reminders.create(userId, body);
    await this.audit.record(admin!.id, "reminder_created_by_admin", userId, { reminderId: result.id });
    return result;
  }

  @Post("reminders/:reminderId/cancel")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async cancelReminder(@Param("userId") userId: string, @Param("reminderId") reminderId: string, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.reminders.cancel(userId, reminderId);
    await this.audit.record(admin!.id, "reminder_cancelled_by_admin", userId, { reminderId });
    return result;
  }

}
