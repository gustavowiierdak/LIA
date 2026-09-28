import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { AdminRole } from "@assessor/database/generated";
import { AdminAuthGuard } from "../auth/admin-auth.guard";
import { AdminRolesGuard } from "../auth/admin-roles.guard";
import { AdminRoles } from "../auth/admin-user.decorator";
import { CurrentAdmin } from "../auth/current-admin.decorator";
import type { AdminRequest } from "../auth/admin-auth.guard";
import { AdminAuditService } from "./admin-audit.service";
import { AdminService } from "./admin.service";
import { AiConfigurationService } from "../configuration/ai-configuration.service";
import { AssistantProfileConfigurationService } from "../configuration/assistant-profile-configuration.service";
import { UpdateAiSettingsDto } from "./dto/update-ai-settings.dto";
import { UpdateAssistantProfileDto } from "./dto/update-assistant-profile.dto";
import { UpdateWhatsAppSettingsDto } from "./dto/update-whatsapp-settings.dto";
import { UpdateAdminUserDto } from "./dto/update-admin-user.dto";
import { WhatsAppConfigurationService } from "../configuration/whatsapp-configuration.service";

@Controller("admin")
@UseGuards(AdminAuthGuard, AdminRolesGuard)
@AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS, AdminRole.SUPPORT, AdminRole.READ_ONLY)
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly audit: AdminAuditService,
    private readonly aiConfiguration: AiConfigurationService,
    private readonly assistantProfile: AssistantProfileConfigurationService,
    private readonly whatsappConfiguration: WhatsAppConfigurationService,
  ) {}

  @Get("overview") overview() { return this.admin.overview(); }
  @Get("users") users(@Query("q") query?: string) { return this.admin.users(query); }

  @Patch("users/:userId")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  async updateUser(
    @Param("userId") userId: string,
    @Body() input: UpdateAdminUserDto,
    @CurrentAdmin() admin: AdminRequest["admin"],
  ) {
    const user = await this.admin.updateUser(userId, input);
    await this.audit.record(admin!.id, "user_identity_updated", userId, {
      nameUpdated: input.name !== undefined,
      phoneUpdated: input.phone !== undefined,
      whatsappIdUpdated: input.whatsappId !== undefined,
      timezoneUpdated: input.timezone !== undefined,
      statusUpdated: input.isActive !== undefined,
      accountStatus: input.accountStatus,
      trialEndsAt: input.trialEndsAt,
      provider: input.provider,
    });
    return user;
  }

  @Get("actions") actions() { return this.admin.actionLogs(); }
  @Get("reminders") reminders() { return this.admin.reminders(); }
  @Get("integrations") integrations() { return this.admin.integrations(); }
  @Get("operations") operations() { return this.admin.operations(); }

  @Get("ai-settings")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  aiSettings() { return this.aiConfiguration.status(); }

  @Patch("ai-settings")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  async updateAiSettings(@Body() input: UpdateAiSettingsDto, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const settings = await this.aiConfiguration.update(input);
    await this.audit.record(admin!.id, "ai_settings_updated", undefined, {
      apiKeyUpdated: Boolean(input.apiKey),
      apiKeyReset: Boolean(input.resetApiKey),
      modelUpdated: Boolean(input.model),
      transcriptionModelUpdated: Boolean(input.transcriptionModel),
    });
    return settings;
  }

  @Post("ai-settings/test-connection")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  testAiConnection() { return this.aiConfiguration.testConnection(); }

  @Get("assistant-profile")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  assistantProfileSettings() { return this.assistantProfile.runtimeConfiguration(); }

  @Patch("assistant-profile")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  async updateAssistantProfile(@Body() input: UpdateAssistantProfileDto, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const profile = await this.assistantProfile.update(input);
    await this.audit.record(admin!.id, "assistant_profile_updated", undefined, {
      displayNameUpdated: input.displayName !== undefined,
      styleUpdated: input.styleInstructions !== undefined,
      proactivityUpdated: input.proactivity !== undefined,
      dailyBriefingUpdated: input.dailyBriefingEnabled !== undefined || input.dailyBriefingHour !== undefined,
    });
    return profile;
  }

  @Get("whatsapp-settings")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  whatsappSettings() { return this.whatsappConfiguration.status(); }

  @Patch("whatsapp-settings")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  async updateWhatsAppSettings(@Body() input: UpdateWhatsAppSettingsDto, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const settings = await this.whatsappConfiguration.update(input);
    await this.audit.record(admin!.id, "whatsapp_settings_updated", undefined, {
      provider: input.provider,
      evolutionUrlUpdated: Boolean(input.evolutionApiUrl),
      evolutionInstanceUpdated: Boolean(input.evolutionInstance),
      evolutionApiKeyUpdated: Boolean(input.evolutionApiKey),
      evolutionWebhookApiKeyUpdated: Boolean(input.evolutionWebhookApiKey),
      telegramBotTokenUpdated: Boolean(input.telegramBotToken),
      telegramWebhookSecretUpdated: Boolean(input.telegramWebhookSecret),
      telegramWebhookUrlUpdated: Boolean(input.telegramWebhookUrl),
    });
    return settings;
  }

  @Post("whatsapp-settings/test-evolution")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  testEvolution() { return this.whatsappConfiguration.testEvolution(); }

  @Post("whatsapp-settings/test-telegram")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  testTelegram() { return this.whatsappConfiguration.testTelegram(); }

  @Post("whatsapp-settings/register-telegram-webhook")
  @AdminRoles(AdminRole.SUPER_ADMIN)
  async registerTelegramWebhook(@CurrentAdmin() admin: AdminRequest["admin"]) {
    const result = await this.whatsappConfiguration.registerTelegramWebhook();
    await this.audit.record(admin!.id, "telegram_webhook_registered", undefined, { active: result.status === "connected" });
    return result;
  }

  @Post("reminders/:reminderId/retry")
  @AdminRoles(AdminRole.SUPER_ADMIN, AdminRole.OPERATIONS)
  async retryReminder(@Param("reminderId") reminderId: string, @CurrentAdmin() admin: AdminRequest["admin"]) {
    const reminder = await this.admin.retryReminder(reminderId);
    await this.audit.record(admin!.id, "reminder_retried_by_admin", reminder.userId, { reminderId });
    return reminder;
  }
}
