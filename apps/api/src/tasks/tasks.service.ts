import { Injectable, NotFoundException } from "@nestjs/common";
import { createTaskInput } from "@assessor/contracts";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  create(userId: string, rawInput: unknown) {
    const input = createTaskInput.parse(rawInput);
    return this.prisma.task.create({ data: { ...input, userId, dueAt: input.dueAt ? new Date(input.dueAt) : undefined } });
  }

  list(userId: string, status: "PENDING" | "COMPLETED" | "CANCELLED" = "PENDING") {
    return this.prisma.task.findMany({ where: { userId, status }, orderBy: [{ priority: "desc" }, { dueAt: "asc" }] });
  }

  async complete(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({ where: { id: taskId, userId, status: "PENDING" } });
    if (!task) throw new NotFoundException("Tarefa não encontrada.");
    return this.prisma.task.update({ where: { id: taskId, userId }, data: { status: "COMPLETED", completedAt: new Date() } });
  }

  async delete(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({ where: { id: taskId, userId } });
    if (!task) throw new NotFoundException("Tarefa não encontrada.");
    return this.prisma.task.delete({ where: { id: taskId, userId } });
  }
}
