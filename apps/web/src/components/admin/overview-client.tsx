"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BellRing, CheckCircle2, Clock3, Ellipsis, MessageCircle, RefreshCw, Search, UsersRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminFetch } from "@/lib/admin-api";

type OverviewResponse = {
  metrics: { users: number; messages: number; remindersSent: number; reminderFailures: number };
  pendingReminders: Array<{ id: string; message: string; scheduledAt: string; user: { name: string | null; phone: string } }>;
};

type ActionResponse = {
  id: string;
  action: string;
  status: "PENDING_CONFIRMATION" | "SUCCESS" | "FAILED" | "CANCELLED";
  createdAt: string;
  user: { name: string | null; phone: string };
};

type Activity = { id: string; time: string; user: string; phone: string; action: string; status: "Concluído" | "Falhou" | "Pendente" };

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const statusDetails = {
  Concluído: { variant: "success" as const, icon: CheckCircle2 },
  Falhou: { variant: "warning" as const, icon: AlertTriangle },
  Pendente: { variant: "pending" as const, icon: Clock3 },
};

function activityStatus(status: ActionResponse["status"]): Activity["status"] {
  const statuses: Record<ActionResponse["status"], Activity["status"]> = { SUCCESS: "Concluído", FAILED: "Falhou", CANCELLED: "Falhou", PENDING_CONFIRMATION: "Pendente" };
  return statuses[status];
}

function Metric({ icon: Icon, label, value, detail, warning = false }: { icon: typeof UsersRound; label: string; value: string; detail: string; warning?: boolean }) {
  return (
    <Card className="gap-4 py-5">
      <CardHeader className="gap-3 px-5">
        <CardDescription>{label}</CardDescription>
        <CardAction><span className={warning ? "grid size-10 place-items-center rounded-full bg-warning-bg text-warning" : "grid size-10 place-items-center rounded-full bg-secondary text-primary"}><Icon className="size-5" strokeWidth={1.8} aria-hidden="true" /></span></CardAction>
      </CardHeader>
      <CardContent className="px-5"><p className="font-display text-3xl font-medium tracking-[-0.04em] text-foreground">{value}</p><p className={warning ? "mt-2 font-mono text-[10px] text-warning" : "mt-2 font-mono text-[10px] text-primary"}>{detail}</p></CardContent>
    </Card>
  );
}

function AttentionItem({ title, detail, time }: { title: string; detail: string; time: string }) {
  return <article className="flex gap-3 py-4"><span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-warning-bg text-warning"><BellRing className="size-4" strokeWidth={1.8} aria-hidden="true" /></span><div className="min-w-0 flex-1"><h3 className="text-sm font-semibold text-foreground">{title}</h3><p className="mt-1 text-xs text-muted-foreground">{detail}</p><p className="mt-2 font-mono text-[9px] text-muted-foreground">{time}</p></div><Button variant="ghost" size="icon-xs" aria-label={`Ver detalhes de ${title}`}><Ellipsis aria-hidden="true" /></Button></article>;
}

export function OverviewClient() {
  const [query, setQuery] = useState("");
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [error, setError] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const visibleActivity = useMemo(() => activity.filter((item) => `${item.user} ${item.phone} ${item.action}`.toLowerCase().includes(normalizedQuery)), [activity, normalizedQuery]);

  const loadOverview = useCallback(async () => {
    setError("");
    try {
      const [overviewData, actionData] = await Promise.all([adminFetch<OverviewResponse>("overview"), adminFetch<ActionResponse[]>("actions")]);
      setOverview(overviewData);
      setActivity(actionData.slice(0, 6).map((item) => ({ id: item.id, time: dateFormatter.format(new Date(item.createdAt)), user: item.user.name ?? "Sem nome", phone: item.user.phone, action: item.action, status: activityStatus(item.status) })));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a visão geral.");
    }
  }, []);

  useEffect(() => { void loadOverview(); }, [loadOverview]);

  if (error) return <Card className="border-warning/30 bg-warning-bg"><CardHeader><CardTitle className="flex items-center gap-2 text-warning-foreground"><AlertTriangle aria-hidden="true" />Não foi possível carregar a visão geral</CardTitle><CardDescription className="text-warning-foreground/80">{error}</CardDescription></CardHeader><CardFooter><Button variant="outline" onClick={() => void loadOverview()}><RefreshCw data-icon="inline-start" />Tentar novamente</Button></CardFooter></Card>;
  if (!overview) return <div className="grid min-h-[320px] place-items-center rounded-lg border border-dashed bg-card text-sm text-muted-foreground">Carregando visão geral…</div>;

  return <>
    <div className="mb-7 flex flex-col justify-between gap-5 md:flex-row md:items-end"><div><h1 className="font-display text-4xl font-medium tracking-[-0.045em] text-foreground">Visão geral</h1><p className="mt-1.5 font-mono text-[11px] text-muted-foreground">Terça · 22 jul</p></div><div className="flex w-full gap-2 md:w-auto"><label className="relative w-full md:hidden"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder="Filtrar atividade" /></label><Button variant="outline" onClick={() => void loadOverview()}><RefreshCw data-icon="inline-start" />Atualizar</Button></div></div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><Metric icon={UsersRound} label="Usuários ativos" value={overview.metrics.users.toLocaleString("pt-BR")} detail="base atual" /><Metric icon={MessageCircle} label="Mensagens hoje" value={overview.metrics.messages.toLocaleString("pt-BR")} detail="ações recebidas" /><Metric icon={BellRing} label="Lembretes enviados" value={overview.metrics.remindersSent.toLocaleString("pt-BR")} detail="envios concluídos" /><Metric icon={AlertTriangle} label="Falhas na fila" value={overview.metrics.reminderFailures.toLocaleString("pt-BR")} detail="revisar pendências" warning /></div>
    <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]"><Card className="min-w-0 gap-0 overflow-hidden py-0"><CardHeader className="border-b px-5 py-5"><CardTitle>Atividade recente</CardTitle><CardDescription>Ações processadas nas últimas horas</CardDescription><CardAction><Button variant="link" size="sm">Ver todas</Button></CardAction></CardHeader><CardContent className="px-0"><Table className="min-w-[760px]"><TableHeader className="bg-muted/70"><TableRow><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Data e hora</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Usuário</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">WhatsApp</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Ação da IA</TableHead><TableHead className="h-11 px-5 font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">Status</TableHead><TableHead className="w-12" /></TableRow></TableHeader><TableBody>{visibleActivity.length === 0 ? <TableRow><TableCell colSpan={6} className="h-28 text-center text-sm text-muted-foreground">Nenhuma ação registrada para este filtro.</TableCell></TableRow> : visibleActivity.map((item) => { const status = statusDetails[item.status]; const StatusIcon = status.icon; return <TableRow key={item.id}><TableCell className="px-5 py-4 font-mono text-[10px] text-muted-foreground">{item.time}</TableCell><TableCell className="px-5 py-4 font-semibold text-foreground">{item.user}</TableCell><TableCell className="px-5 py-4 text-muted-foreground"><span className="inline-flex items-center gap-2"><MessageCircle className="size-4 text-primary" strokeWidth={1.8} aria-hidden="true" />{item.phone}</span></TableCell><TableCell className="px-5 py-4 text-muted-foreground">{item.action}</TableCell><TableCell className="px-5 py-4"><Badge variant={status.variant}><StatusIcon aria-hidden="true" />{item.status}</Badge></TableCell><TableCell><Button variant="ghost" size="icon-sm" aria-label={`Mais opções para ${item.user}`}><Ellipsis aria-hidden="true" /></Button></TableCell></TableRow>; })}</TableBody></Table></CardContent><CardFooter className="justify-between border-t px-5 py-4"><span className="font-mono text-[9px] text-muted-foreground">{visibleActivity.length} de {activity.length} registros</span><Button variant="link" size="sm">Abrir histórico</Button></CardFooter></Card><Card className="gap-0 py-0"><CardHeader className="border-b px-5 py-5"><CardTitle>Atenção necessária</CardTitle><CardDescription>Itens que precisam de ação</CardDescription></CardHeader><CardContent className="px-5">{overview.pendingReminders.length === 0 ? <p className="py-8 text-sm text-muted-foreground">Nenhuma pendência no momento.</p> : overview.pendingReminders.slice(0, 3).map((reminder, index) => <div key={reminder.id}>{index > 0 ? <Separator /> : null}<AttentionItem title={reminder.message} detail={reminder.user.name ?? reminder.user.phone} time={dateFormatter.format(new Date(reminder.scheduledAt))} /></div>)}</CardContent><CardFooter className="border-t px-5 py-4"><Button variant="link" size="sm">Ver todas as pendências ({overview.pendingReminders.length})</Button></CardFooter></Card></div>
  </>;
}
