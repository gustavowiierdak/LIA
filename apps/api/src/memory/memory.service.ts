import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

type MemoryFact = string | string[];
type MemoryFacts = Record<string, MemoryFact>;

@Injectable()
export class MemoryService {
  constructor(private readonly prisma: PrismaService) {}

  async context(userId: string) {
    const [memory, messages] = await Promise.all([
      this.prisma.userMemory.findUnique({ where: { userId } }),
      this.prisma.conversationMessage.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 12 }),
    ]);
    return {
      summary: memory?.summary ?? "",
      facts: this.parseFacts(memory?.facts),
      messages: messages.reverse().map((message) => ({ role: message.role === "USER" ? "user" as const : "assistant" as const, content: message.content })),
    };
  }

  async addUserMessage(userId: string, content: string) {
    await this.prisma.conversationMessage.create({ data: { userId, role: "USER", content: content.trim().slice(0, 12_000) } });
    await this.updateFacts(userId, content);
  }

  async addAssistantMessage(userId: string, content: string) {
    await this.prisma.conversationMessage.create({ data: { userId, role: "ASSISTANT", content: this.redactSecrets(content).slice(0, 12_000) } });
    await this.compactIfNeeded(userId);
  }

  async clear(userId: string) {
    await this.prisma.$transaction([
      this.prisma.conversationMessage.deleteMany({ where: { userId } }),
      this.prisma.userMemory.deleteMany({ where: { userId } }),
    ]);
    return { cleared: true };
  }

  async rememberFacts(userId: string, facts: MemoryFacts) {
    if (!Object.keys(facts).length) return;
    const current = await this.prisma.userMemory.findUnique({ where: { userId }, select: { facts: true } });
    const merged = { ...this.parseFacts(current?.facts), ...facts };
    await this.prisma.userMemory.upsert({
      where: { userId },
      create: { userId, facts: merged },
      update: { facts: merged },
    });
  }

  private async updateFacts(userId: string, content: string) {
    const facts = this.extractFacts(content);
    await this.rememberFacts(userId, facts);
  }

  private async compactIfNeeded(userId: string) {
    const count = await this.prisma.conversationMessage.count({ where: { userId } });
    if (count < 20 || count % 10 !== 0) return;
    const older = await this.prisma.conversationMessage.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, skip: 12, take: 20, select: { role: true, content: true, createdAt: true } });
    if (!older.length) return;
    const current = await this.prisma.userMemory.findUnique({ where: { userId }, select: { summary: true } });
    const excerpt = older.reverse().map((message) => `${message.role === "USER" ? "Usuário" : "LIA"}: ${message.content.replace(/\s+/g, " ").slice(0, 240)}`).join("\n");
    const summary = `${current?.summary ? `${current.summary}\n` : ""}${excerpt}`.slice(-6_000);
    await this.prisma.userMemory.upsert({ where: { userId }, create: { userId, summary }, update: { summary } });
  }

  private extractFacts(content: string): MemoryFacts {
    const facts: MemoryFacts = {};
    const name = content.match(/(?:meu nome é|me chame de|pode me chamar de)\s+([^.!?,\n]{2,60})/i)?.[1]?.replace(/\s+e\s+(?:prefiro|moro|resido)\b.*$/i, "").trim();
    if (name) facts.name = name;
    const preference = content.match(/(?:eu )?prefiro\s+([^.!?\n]{2,120})/i)?.[1]?.trim();
    if (preference) facts.preference = preference;
    const location = content.match(/(?:moro|resido)\s+(?:em|no|na)\s+([^.!?,\n]{2,80})/i)?.[1]?.trim();
    if (location) facts.location = location;
    return facts;
  }

  private parseFacts(value: unknown): MemoryFacts {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return value as MemoryFacts;
  }

  private redactSecrets(content: string) {
    return content.replace(/(\/app\/access\?token=)[^\s]+/gi, "$1[redacted]");
  }
}
