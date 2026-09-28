import { z } from "zod";

// A daily window is not a single interval RRULE: it must reset at the local
// opening time each day, including across UTC-offset changes.
const prefix = "LIA_DAILY_V1:";
const schema = z.object({
  timezone: z.string().refine((value) => {
    try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
  }),
  intervalMinutes: z.number().int().min(1).max(1440),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(0).max(1439),
}).refine((value) => value.startMinute !== value.endMinute, "Informe uma janela diária com início e término diferentes.");
export type DailyRoutineSchedule = z.infer<typeof schema>;

export function encodeDailyRoutine(value: DailyRoutineSchedule) {
  return prefix + JSON.stringify(schema.parse(value));
}

export function decodeDailyRoutine(rule: string): DailyRoutineSchedule | undefined {
  return rule.startsWith(prefix) ? schema.parse(JSON.parse(rule.slice(prefix.length))) : undefined;
}

export function localDateAt(value: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  return ["year", "month", "day"].map((name) => parts.find((part) => part.type === name)!.value).join("-");
}

export function shiftLocalDate(date: string, days: number) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function localMinuteToUtc(date: string, minute: number, timezone: string) {
  const nominal = new Date(date + "T00:00:00Z").getTime() + minute * 60_000;
  let result = nominal;
  for (let i = 0; i < 3; i++) {
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" })
      .formatToParts(new Date(result)).find((part) => part.type === "timeZoneName")!.value;
    const match = offset.match(/^GMT([+-])(\d{2}):(\d{2})$/);
    const minutes = match ? (Number(match[2]) * 60 + Number(match[3])) * (match[1] === "+" ? 1 : -1) : 0;
    const adjusted = nominal - minutes * 60_000;
    if (adjusted === result) break;
    result = adjusted;
  }
  return new Date(result);
}

/** First slot strictly after the cursor; missed slots are not replayed. */
export function nextDailyRoutineOccurrence(schedule: DailyRoutineSchedule, after: Date) {
  const valid = schema.parse(schedule);
  const date = localDateAt(after, valid.timezone);
  // Yesterday is included for windows that cross midnight.
  for (let day = -1; day <= 2; day++) {
    const windowDate = shiftLocalDate(date, day);
    const end = valid.endMinute < valid.startMinute ? valid.endMinute + 1440 : valid.endMinute;
    for (let minute = valid.startMinute; minute <= end; minute += valid.intervalMinutes) {
      const slotDate = shiftLocalDate(windowDate, Math.floor(minute / 1440));
      const slot = localMinuteToUtc(slotDate, minute % 1440, valid.timezone);
      if (slot <= after) continue;
      // Nonexistent local times during a DST jump are skipped.
      const rendered = new Intl.DateTimeFormat("en-GB", { timeZone: valid.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(slot);
      const expected = `${String(Math.floor((minute % 1440) / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
      if (rendered === expected && localDateAt(slot, valid.timezone) === slotDate) return slot;
    }
  }
  throw new Error("Não foi possível calcular o próximo horário da rotina.");
}
