import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@assessor/database/generated";
import axios from "axios";
import { rrulestr } from "rrule";
import { z } from "zod";
import { PrismaService } from "../prisma/prisma.service";
import { InformationRoutineQueueService } from "../queues/information-routine-queue.service";

const HOME_LOCATION_KEY = "home_location";

const createSchema = z.object({
  type: z.enum(["NEWS", "EXCHANGE_RATE", "MORNING_BRIEFING", "WEATHER"]),
  title: z.string().trim().min(2).max(100),
  prompt: z.string().trim().min(2).max(240).optional(),
  location: z.string().trim().min(2).max(120).optional(),
  scheduledAt: z.string().datetime(),
  recurrenceRule: z.string().trim().min(10).max(500),
});

const updateSchema = createSchema.partial().extend({ routineId: z.string().uuid() });

type GeocodedLocation = { location: string; latitude: number; longitude: number };

@Injectable()
export class InformationRoutinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: InformationRoutineQueueService,
  ) {}

  async create(userId: string, input: unknown) {
    const value = createSchema.parse(input);
    const scheduledAt = this.normalizeSchedule(new Date(value.scheduledAt), value.recurrenceRule);
    const place = value.type === "WEATHER"
      ? await this.resolveWeatherLocation(userId, value.location)
      : undefined;
    const routine = await this.prisma.informationRoutine.create({
      data: {
        userId,
        type: value.type,
        title: value.title,
        prompt: value.prompt,
        scheduledAt,
        recurrenceRule: value.recurrenceRule,
        ...place,
      },
    });
    try {
      await this.queue.schedule(routine.id, routine.scheduledAt);
      return routine;
    } catch (error) {
      await this.prisma.informationRoutine.delete({ where: { id: routine.id } });
      throw error;
    }
  }

  list(userId: string) {
    return this.prisma.informationRoutine.findMany({
      where: { userId, status: { not: "CANCELLED" } },
      orderBy: [{ status: "asc" }, { scheduledAt: "asc" }],
    });
  }

  async update(userId: string, input: unknown) {
    const value = updateSchema.parse(input);
    const current = await this.findActive(userId, value.routineId);
    const recurrenceRule = value.recurrenceRule ?? current.recurrenceRule;
    const requestedAt = value.scheduledAt ? new Date(value.scheduledAt) : current.scheduledAt;
    const scheduledAt = value.scheduledAt || value.recurrenceRule
      ? this.normalizeSchedule(requestedAt, recurrenceRule)
      : current.scheduledAt;
    const type = value.type ?? current.type;
    const place = type === "WEATHER"
      ? await this.resolveWeatherLocation(userId, value.location ?? current.location ?? undefined)
      : { location: null, latitude: null, longitude: null };
    await this.queue.cancel(current.id, current.scheduledAt);
    const routine = await this.prisma.informationRoutine.update({
      where: { id: current.id },
      data: {
        type: value.type,
        title: value.title,
        prompt: value.prompt,
        recurrenceRule: value.recurrenceRule,
        scheduledAt,
        status: "ACTIVE",
        ...place,
      },
    });
    await this.queue.schedule(routine.id, routine.scheduledAt);
    return routine;
  }

  async cancel(userId: string, routineId: string) {
    const routine = await this.findActive(userId, routineId);
    await this.queue.cancel(routine.id, routine.scheduledAt);
    return this.prisma.informationRoutine.update({
      where: { id: routine.id },
      data: { status: "CANCELLED" },
    });
  }

  async getLocation(userId: string) {
    const location = await this.storedLocation(userId);
    return { location: location ?? null, configured: Boolean(location) };
  }

  async setLocation(userId: string, rawLocation: string) {
    const place = await this.geocode(rawLocation);
    await this.saveLocation(userId, place.location);
    const routines = await this.prisma.informationRoutine.findMany({
      where: { userId, type: "WEATHER", status: { not: "CANCELLED" } },
    });
    for (const routine of routines) {
      await this.queue.cancel(routine.id, routine.scheduledAt);
      const wasPausedWithoutLocation = routine.status === "PAUSED" && !routine.location;
      const scheduledAt = wasPausedWithoutLocation
        ? this.normalizeSchedule(routine.scheduledAt, routine.recurrenceRule)
        : routine.scheduledAt;
      const updated = await this.prisma.informationRoutine.update({
        where: { id: routine.id },
        data: { ...place, scheduledAt, ...(wasPausedWithoutLocation ? { status: "ACTIVE" } : {}) },
      });
      if (updated.status === "ACTIVE") await this.queue.schedule(updated.id, updated.scheduledAt);
    }
    return { ...place, updatedRoutines: routines.length };
  }

  async clearLocation(userId: string) {
    const routines = await this.prisma.informationRoutine.findMany({
      where: { userId, type: "WEATHER", status: { not: "CANCELLED" } },
    });
    await Promise.all(routines.map((routine) => this.queue.cancel(routine.id, routine.scheduledAt)));
    const memory = await this.prisma.userMemory.findUnique({ where: { userId } });
    const facts = memory?.facts && typeof memory.facts === "object" && !Array.isArray(memory.facts)
      ? { ...(memory.facts as Record<string, Prisma.JsonValue>) }
      : {};
    delete facts.location;
    await this.prisma.$transaction([
      this.prisma.userPreference.deleteMany({ where: { userId, key: HOME_LOCATION_KEY } }),
      this.prisma.informationRoutine.updateMany({
        where: { userId, type: "WEATHER", status: { not: "CANCELLED" } },
        data: { status: "PAUSED", location: null, latitude: null, longitude: null },
      }),
      ...(memory ? [this.prisma.userMemory.update({ where: { userId }, data: { facts: facts as Prisma.InputJsonValue } })] : []),
    ]);
    return { cleared: true, pausedRoutines: routines.length };
  }

  private async resolveWeatherLocation(userId: string, provided?: string) {
    const location = provided ?? await this.storedLocation(userId);
    if (!location) {
      throw new BadRequestException("Para enviar a previsão do tempo, preciso saber sua cidade. Em qual cidade você está?");
    }
    const place = await this.geocode(location);
    await this.saveLocation(userId, place.location);
    return place;
  }

  private async storedLocation(userId: string) {
    const [preference, memory] = await Promise.all([
      this.prisma.userPreference.findUnique({ where: { userId_key: { userId, key: HOME_LOCATION_KEY } } }),
      this.prisma.userMemory.findUnique({ where: { userId }, select: { facts: true } }),
    ]);
    if (preference?.value.trim()) return preference.value.trim();
    const facts = memory?.facts;
    if (facts && typeof facts === "object" && !Array.isArray(facts)) {
      const location = (facts as Record<string, unknown>).location;
      if (typeof location === "string" && location.trim()) return location.trim();
    }
    return undefined;
  }

  private saveLocation(userId: string, location: string) {
    return this.prisma.userPreference.upsert({
      where: { userId_key: { userId, key: HOME_LOCATION_KEY } },
      create: { userId, key: HOME_LOCATION_KEY, value: location },
      update: { value: location },
    });
  }

  private async geocode(rawLocation: string): Promise<GeocodedLocation> {
    try {
      const { data } = await axios.get<{
        results?: Array<{ name: string; latitude: number; longitude: number; admin1?: string; country?: string; country_code?: string }>;
      }>("https://geocoding-api.open-meteo.com/v1/search", {
        params: { name: rawLocation.trim(), count: 5, language: "pt", format: "json" },
        timeout: 10_000,
      });
      const result = data.results?.find((item) => item.country_code === "BR") ?? data.results?.[0];
      if (!result) throw new BadRequestException(`Não encontrei a cidade “${rawLocation.trim()}”. Informe cidade e estado, por exemplo: Ponta Grossa, Paraná.`);
      const parts = [result.name, result.admin1, result.country_code === "BR" ? undefined : result.country].filter(Boolean) as string[];
      return { location: [...new Set(parts)].join(", "), latitude: result.latitude, longitude: result.longitude };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException("Não consegui validar essa cidade agora. Tente novamente em instantes.");
    }
  }

  private async findActive(userId: string, routineId: string) {
    const routine = await this.prisma.informationRoutine.findFirst({
      where: { id: routineId, userId, status: { not: "CANCELLED" } },
    });
    if (!routine) throw new NotFoundException("Rotina informativa não encontrada.");
    return routine;
  }

  private normalizeSchedule(requestedAt: Date, recurrenceRule: string) {
    if (Number.isNaN(requestedAt.getTime())) throw new BadRequestException("Horário da rotina inválido.");
    if (!/FREQ=(?:DAILY|WEEKLY)(?:;|$)/i.test(recurrenceRule)) {
      throw new BadRequestException("No momento, briefings podem ser diários ou semanais.");
    }
    try {
      const parsed = rrulestr(recurrenceRule, /^DTSTART[;:]/m.test(recurrenceRule) ? {} : { dtstart: requestedAt });
      if (requestedAt.getTime() > Date.now() + 5_000) return requestedAt;
      const next = parsed.after(new Date(), true);
      if (!next) throw new BadRequestException("A recorrência informada já terminou.");
      return next;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException("Regra de recorrência inválida.");
    }
  }
}
