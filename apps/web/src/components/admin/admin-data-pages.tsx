"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Bot, Clock3, Database, KeyRound, MessageCircle, RefreshCw, RotateCcw, Search, Send, Server, Settings2, ShieldCheck, UsersRound, Webhook } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminFetch } from "@/lib/admin-api";
import { AiSettingsForm } from "@/components/admin/ai-settings-form";
import { WhatsAppSettingsForm } from "@/components/admin/whatsapp-settings-form";
import { TelegramSettingsForm } from "@/components/admin/telegram-settings-form";

type UserRow = {
  id: string;
  name: string | null;
  phone: string;
  whatsappId: string;
  timezone: string;
  createdAt: string;
  _count: { appointments: number; tasks: number };
};

type ActionRow = {
  id: string;
  action: string;
  input: unknown;
  output: unknown;
  status: "PENDING_CONFIRMATION" | "SUCCESS" | "FAILED" | "CANCELLED";
  createdAt: string;
  user: { name: string | null; phone: string; whatsappId: string };
};

type ReminderRow = {
  id: string;
  message: string;
  scheduledAt: string;
  recurrenceRule: string | null;
  status: "PENDING" | "PROCESSING" | "SENT" | "CANCELLED" | "FAILED";
  sentAt: string | null;
  user: { name: string | null; phone: string };
};

type Integrations = {
  provider: "meta" | "evolution";
  ai: { configured: boolean; model: string; required: string[] };
  meta: { configured: boolean; webhookPath: string; required: string[] };
  evolution: { configured: boolean; webhookPath: string; required: string[] };
  telegram: { configured: boolean; webhookPath: string; required: string[] };
};

type Operations = {
  provider: "meta" | "evolution";
  telegramConfigured: boolean;
  users: number;
  pendingReminders: number;
  failedReminders: number;
  actionsToday: number;
  staleReminders: number;
  aiFailures: number;
  deliveryFailures: number;
  notifications: Array<{ id: string; severity: "info" | "warning" | "critical"; title: string; description: string; href?: string; actionLabel?: string }>;
  worker: string;
};

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

function formatDate(value: string | null) {
  return value ? dateFormatter.format(new Date(value)) : "—";
}

function formatJson(value: unknown) {
  if (value == null) return "—";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return "Dados estruturados";
  }
}

function statusLabel(status: string) {
  return {
    PENDING_CONFIRMATION: "Confirmação",
    SUCCESS: "Concluído",
    FAILED: "Falhou",
    CANCELLED: "Cancelada",
    PENDING: "Pendente",
    PROCESSING: "Processando",
    SENT: "Enviado",
  }[status] ?? status;
}

function statusVariant(status: string) {
  if (["SUCCESS", "SENT"].includes(status)) return "success" as const;
  if (["FAILED", "CANCELLED"].includes(status)) return "warning" as const;
  return "pending" as const;
}

function PageHeader({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
      <div>
        <h1 className="font-display text-4xl font-medium tracking-[-0.045em] text-foreground">{title}</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

function LoadingState() {
  return <div className="grid min-h-[280px] place-items-center rounded-lg border border-dashed bg-card text-sm text-muted-foreground">Carregando dados da operação…</div>;
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card className="border-warning/30 bg-warning-bg">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-warning-foreground"><AlertTriangle aria-hidden="true" /> Não foi possível carregar esta área</CardTitle>
        <CardDescription className="text-warning-foreground/80">{message}</CardDescription>
      </CardHeader>
      <CardFooter><Button variant="outline" onClick={onRetry}><RefreshCw data-icon="inline-start" />Tentar novamente</Button></CardFooter>
    </Card>
  );
}

function EmptyState({ message }: { message: string }) {
  return <div className="grid min-h-[220px] place-items-center rounded-lg border border-dashed bg-card px-6 text-center text-sm text-muted-foreground">{message}</div>;
}

export function UsersPage() {
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [error, setError] = useState("");

  const loadUsers = useCallback(async (search = "") => {
    setError("");
    try {
      setUsers(await adminFetch<UserRow[]>(`users${search ? `?q=${encodeURIComponent(search)}` : ""}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar os usuários.");
    }
  }, []);

  useEffect(() => { void loadUsers(""); }, [loadUsers]);

  return (
    <>
      <PageHeader title="Usuários" description="Pessoas identificadas pelo WhatsApp e seus dados de organização." action={<Button variant="outline" onClick={() => void loadUsers(query)}><RefreshCw data-icon="inline-start" />Atualizar</Button>} />
      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="border-b px-5 py-5">
          <CardTitle>Base de usuários</CardTitle>
          <CardDescription>Até 50 registros mais recentes, separados por número de WhatsApp.</CardDescription>
          <CardAction>
            <form className="relative w-full md:w-64" onSubmit={(event) => { event.preventDefault(); void loadUsers(query); }}>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder="Buscar nome ou telefone" aria-label="Buscar nome ou telefone" />
            </form>
          </CardAction>
        </CardHeader>
        {error ? <CardContent className="p-5"><ErrorState message={error} onRetry={() => void loadUsers(query)} /></CardContent> : users === null ? <CardContent className="p-5"><LoadingState /></CardContent> : users.length === 0 ? <CardContent className="p-5"><EmptyState message="Nenhum usuário encontrado para esta busca." /></CardContent> : (
          <CardContent className="px-0">
            <Table className="min-w-[760px]">
              <TableHeader className="bg-muted/70"><TableRow><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Usuário</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">WhatsApp</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Fuso</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Agenda</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Tarefas</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Criado em</TableHead></TableRow></TableHeader>
              <TableBody>{users.map((user) => <TableRow key={user.id}><TableCell className="px-5 py-4"><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-full bg-secondary font-semibold text-secondary-foreground">{(user.name ?? "??").slice(0, 2).toUpperCase()}</span><div><p className="font-semibold text-foreground">{user.name ?? "Sem nome"}</p><p className="font-mono text-[10px] text-muted-foreground">{user.whatsappId}</p></div></div></TableCell><TableCell className="px-5 py-4 text-muted-foreground">{user.phone}</TableCell><TableCell className="px-5 py-4 font-mono text-[10px] text-muted-foreground">{user.timezone}</TableCell><TableCell className="px-5 py-4"><Badge variant="pending">{user._count.appointments}</Badge></TableCell><TableCell className="px-5 py-4"><Badge variant="pending">{user._count.tasks}</Badge></TableCell><TableCell className="px-5 py-4 font-mono text-[10px] text-muted-foreground">{formatDate(user.createdAt)}</TableCell></TableRow>)}</TableBody>
            </Table>
          </CardContent>
        )}
        <CardFooter className="justify-between border-t px-5 py-4"><span className="font-mono text-[9px] text-muted-foreground">{users ? `${users.length} registros` : "Consultando…"}</span><span className="text-xs text-muted-foreground">Dados protegidos por usuário</span></CardFooter>
      </Card>
    </>
  );
}

export function ActionsPage() {
  const [actions, setActions] = useState<ActionRow[] | null>(null);
  const [error, setError] = useState("");

  async function loadActions() {
    setError("");
    try { setActions(await adminFetch<ActionRow[]>("actions")); } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar as ações."); }
  }
  useEffect(() => { void loadActions(); }, []);

  return <><PageHeader title="Ações da IA" description="Histórico auditável das decisões e ferramentas executadas pela assistente." action={<Button variant="outline" onClick={() => void loadActions()}><RefreshCw data-icon="inline-start" />Atualizar</Button>} />{error ? <ErrorState message={error} onRetry={() => void loadActions()} /> : actions === null ? <LoadingState /> : actions.length === 0 ? <EmptyState message="Ainda não há ações registradas." /> : <Card className="gap-0 overflow-hidden py-0"><CardHeader className="border-b px-5 py-5"><CardTitle>Histórico recente</CardTitle><CardDescription>As entradas abaixo são vinculadas ao usuário identificado no WhatsApp.</CardDescription></CardHeader><CardContent className="px-0"><Table className="min-w-[900px]"><TableHeader className="bg-muted/70"><TableRow><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Data e hora</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Usuário</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Ação</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Entrada</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Status</TableHead></TableRow></TableHeader><TableBody>{actions.map((item) => <TableRow key={item.id}><TableCell className="px-5 py-4 font-mono text-[10px] text-muted-foreground">{formatDate(item.createdAt)}</TableCell><TableCell className="px-5 py-4"><p className="font-semibold text-foreground">{item.user.name ?? "Sem nome"}</p><p className="font-mono text-[10px] text-muted-foreground">{item.user.phone}</p></TableCell><TableCell className="px-5 py-4"><span className="inline-flex items-center gap-2 font-mono text-[10px] text-primary"><Bot className="size-4" aria-hidden="true" />{item.action}</span></TableCell><TableCell className="max-w-[320px] truncate px-5 py-4 text-xs text-muted-foreground">{formatJson(item.input)}</TableCell><TableCell className="px-5 py-4"><Badge variant={statusVariant(item.status)}>{statusLabel(item.status)}</Badge></TableCell></TableRow>)}</TableBody></Table></CardContent><CardFooter className="border-t px-5 py-4"><span className="font-mono text-[9px] text-muted-foreground">{actions.length} ações recentes</span></CardFooter></Card>}</>;
}

export function RemindersPage() {
  const [reminders, setReminders] = useState<ReminderRow[] | null>(null);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState<string | null>(null);

  async function loadReminders() {
    setError("");
    try { setReminders(await adminFetch<ReminderRow[]>("reminders")); } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar os lembretes."); }
  }
  useEffect(() => { void loadReminders(); }, []);

  async function retryReminder(id: string) {
    setRetrying(id);
    try { await adminFetch(`reminders/${id}/retry`, { method: "POST" }); await loadReminders(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível reenfileirar o lembrete."); } finally { setRetrying(null); }
  }

  return <><PageHeader title="Lembretes" description="Fila de envios únicos e recorrentes, com reprocessamento seguro." action={<Button variant="outline" onClick={() => void loadReminders()}><RefreshCw data-icon="inline-start" />Atualizar</Button>} />{error ? <ErrorState message={error} onRetry={() => void loadReminders()} /> : reminders === null ? <LoadingState /> : reminders.length === 0 ? <EmptyState message="Nenhum lembrete cadastrado." /> : <Card className="gap-0 overflow-hidden py-0"><CardHeader className="border-b px-5 py-5"><CardTitle>Fila de lembretes</CardTitle><CardDescription>O envio é idempotente e respeita o fuso horário de cada usuário.</CardDescription></CardHeader><CardContent className="px-0"><Table className="min-w-[900px]"><TableHeader className="bg-muted/70"><TableRow><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Agendado para</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Usuário</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Mensagem</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Recorrência</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Status</TableHead><TableHead className="h-11 px-5" /></TableRow></TableHeader><TableBody>{reminders.map((item) => <TableRow key={item.id}><TableCell className="px-5 py-4 font-mono text-[10px] text-muted-foreground">{formatDate(item.scheduledAt)}</TableCell><TableCell className="px-5 py-4"><p className="font-semibold text-foreground">{item.user.name ?? "Sem nome"}</p><p className="font-mono text-[10px] text-muted-foreground">{item.user.phone}</p></TableCell><TableCell className="max-w-[310px] truncate px-5 py-4 text-sm text-foreground">{item.message}</TableCell><TableCell className="px-5 py-4 font-mono text-[10px] text-muted-foreground">{item.recurrenceRule ?? "Único"}</TableCell><TableCell className="px-5 py-4"><Badge variant={statusVariant(item.status)}>{statusLabel(item.status)}</Badge></TableCell><TableCell className="px-5 py-4">{item.status === "FAILED" ? <Button variant="outline" size="sm" disabled={retrying === item.id} onClick={() => void retryReminder(item.id)}><RotateCcw data-icon="inline-start" />{retrying === item.id ? "Enviando…" : "Tentar novamente"}</Button> : null}</TableCell></TableRow>)}</TableBody></Table></CardContent><CardFooter className="border-t px-5 py-4"><span className="font-mono text-[9px] text-muted-foreground">{reminders.length} lembretes recentes</span></CardFooter></Card>}</>;
}

function OperationsNotifications({ notifications }: { notifications: Operations["notifications"] }) {
  return <Card className="mb-5"><CardHeader><div><CardTitle className="flex items-center gap-2"><AlertTriangle aria-hidden="true" />Central de atenção</CardTitle><CardDescription>Pontos que merecem acompanhamento na operação da LIA.</CardDescription></div><CardAction><Badge variant={notifications.some((item) => item.severity === "critical") ? "warning" : "success"}>{notifications.some((item) => item.severity === "critical") ? "Atenção" : "Em ordem"}</Badge></CardAction></CardHeader><CardContent className="flex flex-col gap-3">{notifications.map((item) => <div key={item.id} className="flex flex-col gap-3 rounded-md border bg-muted/35 p-4 sm:flex-row sm:items-center"><Badge variant={item.severity === "info" ? "success" : "warning"}>{item.severity === "critical" ? "Crítico" : item.severity === "warning" ? "Atenção" : "Tudo certo"}</Badge><div className="min-w-0 flex-1"><p className="text-sm font-semibold text-foreground">{item.title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{item.description}</p></div>{item.href && item.actionLabel ? <Button asChild variant="outline" size="sm"><Link href={item.href}>{item.actionLabel}</Link></Button> : null}</div>)}</CardContent></Card>;
}

export function OperationsPage() {
  const [operations, setOperations] = useState<Operations | null>(null);
  const [error, setError] = useState("");

  async function loadOperations() {
    setError("");
    try { setOperations(await adminFetch<Operations>("operations")); } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar a operação."); }
  }
  useEffect(() => { void loadOperations(); }, []);

  const items = operations ? [{ label: "Usuários identificados", value: operations.users.toLocaleString("pt-BR"), icon: UsersRound, tone: "text-primary bg-secondary" }, { label: "Lembretes pendentes", value: operations.pendingReminders.toLocaleString("pt-BR"), icon: Clock3, tone: "text-primary bg-secondary" }, { label: "Falhas para revisar", value: operations.failedReminders.toLocaleString("pt-BR"), icon: AlertTriangle, tone: "text-warning bg-warning-bg" }, { label: "Ações nas últimas 24h", value: operations.actionsToday.toLocaleString("pt-BR"), icon: Bot, tone: "text-primary bg-secondary" }] : [];
  const queueNeedsAttention = Boolean(operations && (operations.staleReminders || operations.failedReminders));

  return <><PageHeader title="Operação" description="Saúde da fila, volume de ações e canais de mensagem em uso." action={<Button variant="outline" onClick={() => void loadOperations()}><RefreshCw data-icon="inline-start" />Atualizar</Button>} />{error ? <ErrorState message={error} onRetry={() => void loadOperations()} /> : operations === null ? <LoadingState /> : <><OperationsNotifications notifications={operations.notifications} /><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{items.map((item) => <Card key={item.label} className="gap-4 py-5"><CardHeader className="gap-3 px-5"><CardDescription>{item.label}</CardDescription><CardAction><span className={`grid size-10 place-items-center rounded-full ${item.tone}`}><item.icon className="size-5" aria-hidden="true" /></span></CardAction></CardHeader><CardContent className="px-5"><p className="font-display text-3xl font-medium tracking-[-0.04em]">{item.value}</p></CardContent></Card>)}</div><div className="mt-5 grid gap-5 lg:grid-cols-2"><Card><CardHeader><CardTitle className="flex items-center gap-2"><Server aria-hidden="true" />Worker de lembretes</CardTitle><CardDescription>Processamento assíncrono e idempotente</CardDescription></CardHeader><CardContent className="flex items-center gap-3"><span className={queueNeedsAttention ? "size-2.5 rounded-full bg-warning" : "size-2.5 rounded-full bg-primary"} /><div><p className="font-semibold text-foreground">{operations.worker}</p><p className="font-mono text-[10px] text-muted-foreground">{queueNeedsAttention ? "Há lembretes que precisam de revisão na fila" : "Nenhum lembrete ficou aguardando por mais de cinco minutos"}</p></div></CardContent></Card><Card><CardHeader><CardTitle className="flex items-center gap-2"><MessageCircle aria-hidden="true" />Canais ativos</CardTitle><CardDescription>Provedores disponíveis para entrega</CardDescription></CardHeader><CardContent className="flex items-center justify-between gap-4"><div><p className="font-display text-2xl font-medium tracking-[-0.03em]">{operations.provider === "meta" ? "Meta Cloud API" : "Evolution API"}{operations.telegramConfigured ? " + Telegram" : ""}</p><p className="mt-1 text-xs text-muted-foreground">Cada usuário recebe mensagens pelo canal vinculado ao seu cadastro.</p></div><Badge variant="success">Configurado</Badge></CardContent></Card></div></>}</>;
}

export function SettingsPage() {
  const [integrations, setIntegrations] = useState<Integrations | null>(null);
  const [error, setError] = useState("");

  async function loadIntegrations() {
    setError("");
    try { setIntegrations(await adminFetch<Integrations>("integrations")); } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar as integrações."); }
  }
  useEffect(() => { void loadIntegrations(); }, []);

  const providers = integrations ? [{ key: "meta" as const, name: "Meta Cloud API", description: "Canal oficial da WhatsApp Cloud API, com verificação de assinatura e envio pelo Graph API.", icon: ShieldCheck, data: integrations.meta }, { key: "evolution" as const, name: "Evolution API", description: "Conector alternativo para uma instância Evolution hospedada por você.", icon: Webhook, data: integrations.evolution }, { key: "telegram" as const, name: "Telegram Bot", description: "Bot conectado pela API oficial do Telegram, com texto, áudio, lembretes e memória individual.", icon: Send, data: integrations.telegram }] : [];

  return <><PageHeader title="Configurações" description="Preferências operacionais, IA e conexão dos canais usados pela LIA." action={<Button variant="outline" onClick={() => void loadIntegrations()}><RefreshCw data-icon="inline-start" />Atualizar</Button>} />{error ? <ErrorState message={error} onRetry={() => void loadIntegrations()} /> : integrations === null ? <LoadingState /> : <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]"><div className="flex flex-col gap-5"><Card className={integrations.ai.configured ? "border-primary/35 ring-1 ring-primary/15" : ""}><CardHeader><div className="flex items-start justify-between gap-4"><div className="flex items-start gap-3"><span className="grid size-10 place-items-center rounded-md bg-secondary text-primary"><Bot className="size-5" aria-hidden="true" /></span><div><CardTitle>IA da LIA</CardTitle><CardDescription className="mt-1 max-w-xl leading-6">Modelo de linguagem usado para interpretar mensagens e acionar as ferramentas com segurança.</CardDescription></div></div><Badge variant={integrations.ai.configured ? "success" : "pending"}>{integrations.ai.configured ? "Configurada" : "Pendente"}</Badge></div></CardHeader><CardContent><Separator className="mb-5" /><div className="grid gap-4 sm:grid-cols-2"><div><p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">Modelo ativo</p><code className="mt-2 block rounded-md bg-muted px-3 py-2 font-mono text-xs text-foreground">{integrations.ai.model}</code></div><div><p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">Variáveis necessárias</p><p className="mt-2 flex flex-wrap gap-1.5">{integrations.ai.required.map((variable) => <Badge key={variable} variant="pending">{variable}</Badge>)}</p></div></div><AiSettingsForm onSaved={() => void loadIntegrations()} /></CardContent></Card>{providers.map((provider) => { const Icon = provider.icon; const active = provider.key === "telegram" ? provider.data.configured : integrations.provider === provider.key; return <Card key={provider.key} className={active ? "border-primary/35 ring-1 ring-primary/15" : ""}><CardHeader><div className="flex items-start justify-between gap-4"><div className="flex items-start gap-3"><span className={active ? "grid size-10 place-items-center rounded-md bg-secondary text-primary" : "grid size-10 place-items-center rounded-md bg-muted text-muted-foreground"}><Icon className="size-5" aria-hidden="true" /></span><div><CardTitle>{provider.name}</CardTitle><CardDescription className="mt-1 max-w-xl leading-6">{provider.description}</CardDescription></div></div><Badge variant={provider.data.configured ? "success" : "pending"}>{provider.data.configured ? "Configurado" : "Pendente"}</Badge></div></CardHeader><CardContent><Separator className="mb-5" /><div className="grid gap-4 sm:grid-cols-2"><div><p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">Webhook de entrada</p><code className="mt-2 block rounded-md bg-muted px-3 py-2 font-mono text-xs text-foreground">{provider.data.webhookPath}</code></div><div><p className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">Variáveis necessárias</p><p className="mt-2 flex flex-wrap gap-1.5">{provider.data.required.map((variable) => <Badge key={variable} variant="pending">{variable}</Badge>)}</p></div></div>{provider.key === "evolution" ? <WhatsAppSettingsForm onSaved={() => void loadIntegrations()} /> : provider.key === "telegram" ? <TelegramSettingsForm onSaved={() => void loadIntegrations()} /> : null}</CardContent><CardFooter className="justify-between border-t"><span className="text-xs text-muted-foreground">{provider.key === "telegram" ? provider.data.configured ? "Canal independente configurado" : "Disponível para configurar" : active ? "Selecionado no painel" : "Disponível para ativação"}</span>{active ? <Badge variant="success">Em uso</Badge> : null}</CardFooter></Card>; })}</div><Card className="h-fit"><CardHeader><CardTitle className="flex items-center gap-2"><Settings2 aria-hidden="true" />Configuração segura</CardTitle><CardDescription>Cada canal é validado e aplicado pelo servidor.</CardDescription></CardHeader><CardContent className="flex flex-col gap-4 text-sm leading-6 text-muted-foreground"><p>Salve as credenciais, teste a conexão e ative o webhook diretamente pelo cartão do canal.</p><Separator /><div className="flex gap-3"><KeyRound className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" /><p>Chaves de acesso são cifradas e nunca retornam para esta tela.</p></div><div className="flex gap-3"><Database className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" /><p>Eventos recebidos continuam deduplicados por provedor e identificador externo.</p></div></CardContent></Card></div>}</>;
}
