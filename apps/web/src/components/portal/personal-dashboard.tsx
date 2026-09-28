"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowUpRight, BellRing, Brain, CalendarDays, Clock3, ListChecks, MapPin, RefreshCw, Settings2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { portalFetch } from "@/lib/portal-api";

type Appointment = { id: string; title: string; description: string | null; startAt: string; endAt: string };
type Task = { id: string; title: string; priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT"; dueAt: string | null };
type Reminder = { id: string; message: string; scheduledAt: string };
type Action = { id: string; action: string; status: string; createdAt: string };
type Personalization = { name: string | null; preference: string | null; location: string | null; memoryUpdatedAt: string | null; focus: string };
type CustomerAccount = { email: string; status: "PENDING_PAYMENT" | "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED"; trialEndsAt: string | null; linked: boolean; identities: Array<{ provider: string; phone: string; verifiedAt: string }> };
type Dashboard = { user: { name: string | null; phone: string; timezone: string }; account: CustomerAccount | null; preferences: { reminderAdvanceMinutes: number }; personalization: Personalization; today: { appointments: Appointment[]; tasks: Task[]; reminders: Reminder[]; priorities: Task[]; overdueCount: number }; calendar: Appointment[]; summary: string; actions: Action[] };

const timeFormatter = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dateFormatter = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "short" });
const actionFormatter = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function formatTime(value: string) { return timeFormatter.format(new Date(value)); }
function formatDate(value: string) { return dateFormatter.format(new Date(value)); }
function priorityLabel(priority: Task["priority"]) { return { LOW: "Baixa", MEDIUM: "Média", HIGH: "Alta", URGENT: "Urgente" }[priority]; }
function priorityVariant(priority: Task["priority"]) { return priority === "URGENT" || priority === "HIGH" ? "warning" as const : "pending" as const; }

function Loading() { return <div className="grid min-h-[420px] place-items-center rounded-xl border border-dashed bg-card text-sm text-muted-foreground">Carregando seu dia…</div>; }
function Empty({ children }: { children: React.ReactNode }) { return <p className="py-8 text-sm text-muted-foreground">{children}</p>; }

function AgendaCard({ appointments }: { appointments: Appointment[] }) {
  return <Card id="hoje" className="overflow-hidden"><CardHeader><div><CardTitle className="flex items-center gap-2"><CalendarDays className="size-5 text-primary" aria-hidden="true" />Agenda de hoje</CardTitle><CardDescription>Seus compromissos em ordem</CardDescription></div><CardAction><Badge variant="pending">{appointments.length} itens</Badge></CardAction></CardHeader><CardContent>{appointments.length === 0 ? <Empty>Nenhum compromisso marcado para hoje.</Empty> : <div className="divide-y">{appointments.map((appointment) => <div key={appointment.id} className="flex gap-4 py-4 first:pt-0 last:pb-0"><div className="w-14 shrink-0 font-mono text-xs font-semibold text-primary">{formatTime(appointment.startAt)}</div><div className="min-w-0"><p className="font-semibold text-foreground">{appointment.title}</p><p className="mt-1 text-xs text-muted-foreground">{formatTime(appointment.startAt)} — {formatTime(appointment.endAt)}{appointment.description ? ` · ${appointment.description}` : ""}</p></div></div>)}</div>}</CardContent><CardFooter className="border-t"><p className="text-xs text-muted-foreground">Para criar ou alterar, fale com a LIA pelo Telegram.</p></CardFooter></Card>;
}

function PrioritiesCard({ priorities, overdueCount }: { priorities: Task[]; overdueCount: number }) {
  return <Card><CardHeader><CardTitle className="flex items-center gap-2"><Sparkles className="size-5 text-primary" aria-hidden="true" />Prioridades</CardTitle><CardDescription>O que merece sua atenção primeiro</CardDescription></CardHeader><CardContent>{priorities.length === 0 ? <Empty>Nenhuma prioridade destacada hoje.</Empty> : <div className="space-y-3">{priorities.map((task) => <div key={task.id} className="flex items-center gap-3 rounded-md bg-muted/60 px-3 py-3"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-primary"><ListChecks className="size-4" aria-hidden="true" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{task.title}</p>{task.dueAt ? <p className="mt-0.5 text-xs text-muted-foreground">Prazo {formatDate(task.dueAt)}</p> : null}</div><Badge variant={priorityVariant(task.priority)}>{priorityLabel(task.priority)}</Badge></div>)}</div>}</CardContent>{overdueCount > 0 ? <CardFooter className="border-t"><p className="flex items-center gap-2 text-xs text-warning-foreground"><AlertTriangle className="size-4" aria-hidden="true" />{overdueCount} tarefa{overdueCount === 1 ? " atrasada" : "s atrasadas"}</p></CardFooter> : null}</Card>;
}

function MemoryCard({ personalization }: { personalization: Personalization }) {
  const hasFacts = Boolean(personalization.preference || personalization.location);
  return <Card id="memoria"><CardHeader><div><CardTitle className="flex items-center gap-2"><Brain className="size-5 text-primary" aria-hidden="true" />Seu contexto</CardTitle><CardDescription>Detalhes que a LIA usa para deixar sua organização mais útil</CardDescription></div></CardHeader><CardContent className="flex flex-col gap-4"><p className="text-sm font-medium leading-6 text-foreground">{personalization.focus}</p>{hasFacts ? <div className="flex flex-wrap gap-2">{personalization.preference ? <Badge variant="secondary">Prefere: {personalization.preference}</Badge> : null}{personalization.location ? <Badge variant="secondary"><MapPin aria-hidden="true" />{personalization.location}</Badge> : null}</div> : <p className="text-sm leading-6 text-muted-foreground">Conforme você conversa pelo Telegram, a LIA aprende suas preferências para personalizar este espaço.</p>}</CardContent><CardFooter className="border-t"><p className="text-xs text-muted-foreground">Para apagar a memória, envie “apague minha memória” pelo Telegram.</p></CardFooter></Card>;
}

function ConnectionCard({ account }: { account: CustomerAccount }) {
  return <Card><CardHeader><CardTitle>Minha conta no Telegram</CardTitle><CardDescription>{account.email}</CardDescription></CardHeader><CardContent><a href="/app/subscription" className="font-semibold text-primary underline">Assinatura e acesso ao Telegram →</a></CardContent></Card>;
}

function CalendarView({ appointments }: { appointments: Appointment[] }) {
  const [view, setView] = useState<"day" | "week" | "month">("day");
  const now = new Date();
  const limit = view === "day" ? new Date(now.getTime() + 24 * 60 * 60 * 1_000) : view === "week" ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1_000) : new Date(now.getTime() + 31 * 24 * 60 * 60 * 1_000);
  const visible = appointments.filter((appointment) => new Date(appointment.startAt) < limit);
  return <Card id="agenda" className="overflow-hidden"><CardHeader className="border-b"><div><CardTitle>Agenda</CardTitle><CardDescription>Uma visão rápida dos próximos compromissos</CardDescription></div><CardAction><div className="flex rounded-md bg-muted p-1">{(["day", "week", "month"] as const).map((item) => <Button key={item} variant={view === item ? "secondary" : "ghost"} size="sm" onClick={() => setView(item)}>{item === "day" ? "Dia" : item === "week" ? "Semana" : "Mês"}</Button>)}</div></CardAction></CardHeader><CardContent className="px-0">{visible.length === 0 ? <div className="px-5"><Empty>Nenhum compromisso neste período.</Empty></div> : <Table><TableHeader><TableRow><TableHead className="px-5">Data</TableHead><TableHead>Horário</TableHead><TableHead>Compromisso</TableHead></TableRow></TableHeader><TableBody>{visible.map((appointment) => <TableRow key={appointment.id}><TableCell className="px-5 font-mono text-xs text-muted-foreground">{formatDate(appointment.startAt)}</TableCell><TableCell className="font-mono text-xs text-primary">{formatTime(appointment.startAt)}</TableCell><TableCell className="font-semibold">{appointment.title}</TableCell></TableRow>)}</TableBody></Table>}</CardContent></Card>;
}

function SecondaryLists({ tasks, reminders }: { tasks: Task[]; reminders: Reminder[] }) {
  return <div className="grid gap-5 lg:grid-cols-2"><Card><CardHeader><CardTitle className="flex items-center gap-2"><ListChecks className="size-5 text-primary" aria-hidden="true" />Tarefas pendentes</CardTitle><CardDescription>Organizadas por prioridade</CardDescription></CardHeader><CardContent>{tasks.length === 0 ? <Empty>Você não tem tarefas pendentes.</Empty> : <div className="divide-y">{tasks.map((task) => <div key={task.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><span className="size-2 rounded-full bg-primary" /><p className="min-w-0 flex-1 truncate text-sm font-medium">{task.title}</p><Badge variant={priorityVariant(task.priority)}>{priorityLabel(task.priority)}</Badge></div>)}</div>}</CardContent></Card><Card><CardHeader><CardTitle className="flex items-center gap-2"><BellRing className="size-5 text-primary" aria-hidden="true" />Próximos lembretes</CardTitle><CardDescription>O que a LIA vai lembrar você</CardDescription></CardHeader><CardContent>{reminders.length === 0 ? <Empty>Nenhum lembrete próximo.</Empty> : <div className="divide-y">{reminders.map((reminder) => <div key={reminder.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><Clock3 className="size-4 shrink-0 text-primary" aria-hidden="true" /><p className="min-w-0 flex-1 truncate text-sm font-medium">{reminder.message}</p><span className="shrink-0 font-mono text-[10px] text-muted-foreground">{formatDate(reminder.scheduledAt)}</span></div>)}</div>}</CardContent></Card></div>;
}

function HistoryCard({ actions }: { actions: Action[] }) {
  return <Card id="historico"><CardHeader><CardTitle>Histórico da LIA</CardTitle><CardDescription>Últimas ações registradas no seu espaço</CardDescription></CardHeader><CardContent className="px-0">{actions.length === 0 ? <div className="px-5"><Empty>Nenhuma ação registrada ainda.</Empty></div> : <Table><TableHeader><TableRow><TableHead className="px-5">Data</TableHead><TableHead>Ação</TableHead><TableHead>Status</TableHead></TableRow></TableHeader><TableBody>{actions.map((action) => <TableRow key={action.id}><TableCell className="px-5 font-mono text-xs text-muted-foreground">{actionFormatter.format(new Date(action.createdAt))}</TableCell><TableCell className="font-medium">{action.action.replaceAll("_", " ")}</TableCell><TableCell><Badge variant={action.status === "SUCCESS" ? "success" : action.status === "FAILED" ? "warning" : "pending"}>{action.status === "SUCCESS" ? "Concluído" : action.status === "FAILED" ? "Falhou" : "Pendente"}</Badge></TableCell></TableRow>)}</TableBody></Table>}</CardContent></Card>;
}

function PreferencesCard({ dashboard, onSaved }: { dashboard: Dashboard; onSaved: () => Promise<void> }) {
  const [timezone, setTimezone] = useState(dashboard.user.timezone);
  const [advance, setAdvance] = useState(String(dashboard.preferences.reminderAdvanceMinutes));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  async function save() {
    setSaving(true); setSaved(false);
    try { await portalFetch("preferences", { method: "PATCH", body: JSON.stringify({ timezone, reminderAdvanceMinutes: Number(advance) }) }); await onSaved(); setSaved(true); }
    finally { setSaving(false); }
  }
  return <Card><CardHeader><CardTitle className="flex items-center gap-2"><Settings2 className="size-5 text-primary" aria-hidden="true" />Preferências</CardTitle><CardDescription>Como a LIA organiza seus horários e lembretes</CardDescription></CardHeader><CardContent><div className="grid gap-4 md:grid-cols-[1fr_240px_auto] md:items-end"><label className="grid gap-2 text-sm font-medium">Fuso horário<select value={timezone} onChange={(event) => setTimezone(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"><option value="America/Sao_Paulo">Brasília (America/Sao_Paulo)</option><option value="America/Manaus">Manaus (America/Manaus)</option><option value="America/Belem">Belém (America/Belem)</option><option value="America/New_York">Nova York (America/New_York)</option><option value="Europe/Lisbon">Lisboa (Europe/Lisbon)</option><option value="UTC">UTC</option></select></label><label className="grid gap-2 text-sm font-medium">Antecedência dos lembretes<select value={advance} onChange={(event) => setAdvance(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"><option value="0">No horário</option><option value="5">5 minutos antes</option><option value="15">15 minutos antes</option><option value="30">30 minutos antes</option><option value="60">1 hora antes</option><option value="1440">1 dia antes</option></select></label><Button variant="outline" onClick={() => void save()} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button></div>{saved ? <p className="mt-3 text-xs text-primary">Preferências salvas.</p> : null}</CardContent></Card>;
}

export function PersonalDashboard() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const awaitingLink = Boolean(dashboard?.account && !dashboard.account.linked);
  const load = useCallback(async () => { setError(""); try { setDashboard(await portalFetch<Dashboard>("dashboard")); } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar seu dia."); } }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", refresh);
    const timer = awaitingLink ? window.setInterval(refresh, 10000) : undefined;
    return () => { window.removeEventListener("focus", refresh); if (timer) window.clearInterval(timer); };
  }, [load, awaitingLink]);
  if (error) return <Card className="border-warning/30 bg-warning-bg"><CardHeader><CardTitle className="flex items-center gap-2 text-warning-foreground"><AlertTriangle aria-hidden="true" />Não foi possível carregar seu espaço</CardTitle><CardDescription className="text-warning-foreground/80">{error}</CardDescription></CardHeader><CardFooter><Button variant="outline" onClick={() => void load()}><RefreshCw data-icon="inline-start" />Tentar novamente</Button></CardFooter></Card>;
  if (!dashboard) return <Loading />;
  const name = dashboard.personalization.name?.split(" ")[0] ?? dashboard.user.name?.split(" ")[0];
  return <div className="space-y-6"><div className="flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><h1 className="font-display text-4xl font-medium tracking-[-0.05em] text-foreground">{name ? `Bom dia, ${name}.` : "Bom dia."}</h1><p className="mt-2 max-w-xl text-sm text-muted-foreground">{dashboard.summary}</p></div><Button variant="outline" onClick={() => void load()}><RefreshCw data-icon="inline-start" />Atualizar</Button></div>{dashboard.account ? <ConnectionCard account={dashboard.account} /> : null}<div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(300px,0.6fr)]"><AgendaCard appointments={dashboard.today.appointments} /><div className="flex flex-col gap-5"><PrioritiesCard priorities={dashboard.today.priorities} overdueCount={dashboard.today.overdueCount} /><MemoryCard personalization={dashboard.personalization} /></div></div><SecondaryLists tasks={dashboard.today.tasks} reminders={dashboard.today.reminders} /><CalendarView appointments={dashboard.calendar} /><HistoryCard actions={dashboard.actions} /><PreferencesCard dashboard={dashboard} onSaved={load} /><div className="flex items-center justify-center gap-2 pb-4 text-center font-mono text-[10px] text-muted-foreground"><ArrowUpRight className="size-3.5 text-primary" aria-hidden="true" />Organize seu dia pelo Telegram com a LIA.</div></div>;
}
