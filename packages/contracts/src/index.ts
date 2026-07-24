import { z } from "zod";

export const createAppointmentInput = z.object({
  title: z.string().trim().min(1).max(140),
  description: z.string().trim().max(2_000).optional(),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
});

export const updateAppointmentInput = createAppointmentInput.partial().extend({
  appointmentId: z.string().uuid(),
});

export const createTaskInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2_000).optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).default("MEDIUM"),
  dueAt: z.string().datetime().optional(),
});

export const createReminderInput = z.object({
  message: z.string().trim().min(1).max(1_000),
  scheduledAt: z.string().datetime(),
  recurrenceRule: z.string().trim().max(500).optional(),
  appointmentId: z.string().uuid().optional(),
  taskId: z.string().uuid().optional(),
}).refine((data) => !(data.appointmentId && data.taskId), {
  message: "Um lembrete só pode estar ligado a um compromisso ou uma tarefa.",
});

export const whatsappProviderSchema = z.enum(["meta", "evolution"]);
export type WhatsAppProviderName = z.infer<typeof whatsappProviderSchema>;
