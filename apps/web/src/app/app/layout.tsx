import { PersonalShell } from "@/components/portal/personal-shell";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "LIA — Meu espaço", description: "Sua agenda, tarefas e lembretes organizados pela LIA." };

export default function PersonalLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <PersonalShell>{children}</PersonalShell>; }
