import * as bcrypt from "bcrypt";
import { PrismaClient, AdminRole } from "@assessor/database/generated";

async function seed() {
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL;
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!email || !password) throw new Error("Defina ADMIN_BOOTSTRAP_EMAIL e ADMIN_BOOTSTRAP_PASSWORD antes de criar o administrador.");
  const prisma = new PrismaClient();
  await prisma.adminUser.upsert({
    where: { email: email.toLowerCase() },
    update: { name: process.env.ADMIN_BOOTSTRAP_NAME ?? "Administrador", passwordHash: await bcrypt.hash(password, 12), role: AdminRole.SUPER_ADMIN, isActive: true },
    create: { name: process.env.ADMIN_BOOTSTRAP_NAME ?? "Administrador", email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 12), role: AdminRole.SUPER_ADMIN },
  });
  await prisma.$disconnect();
}

void seed();
