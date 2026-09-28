"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Link2, Pencil, RefreshCw, Save, Search, ShieldCheck, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { adminFetch } from "@/lib/admin-api";

type WhatsAppIdentity = {
  id: string;
  provider: string;
  externalId: string;
  phone: string;
  isPrimary: boolean;
  verifiedAt: string;
};

type UserRow = {
  id: string;
  name: string | null;
  phone: string;
  whatsappId: string;
  timezone: string;
  isActive: boolean;
  firstContactAt: string;
  lastSeenAt: string;
  onboardingCompletedAt: string | null;
  createdAt: string;
  whatsappIdentities: WhatsAppIdentity[];
  customerAccount: { email: string; status: "PENDING_PAYMENT" | "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED"; trialEndsAt: string | null; createdAt: string } | null;
  _count: { appointments: number; tasks: number };
};

type UserForm = {
  accountStatus?: "PENDING_PAYMENT" | "TRIAL" | "ACTIVE" | "PAST_DUE" | "SUSPENDED" | "CANCELLED";
  trialEndsAt: string;
  name: string;
  phone: string;
  whatsappId: string;
  timezone: string;
  provider: "meta" | "evolution" | "telegram";
  isActive: boolean;
};

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

function formatDate(value: string | null) {
  return value ? dateFormatter.format(new Date(value)) : "—";
}

function formFromUser(user: UserRow): UserForm {
  const linkedIdentity = user.whatsappIdentities.find((identity) => ["telegram", "evolution", "meta"].includes(identity.provider));
  return {
    accountStatus: user.customerAccount?.status,
    trialEndsAt: user.customerAccount?.trialEndsAt ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(user.customerAccount.trialEndsAt)) : "",
    name: user.name ?? "",
    phone: linkedIdentity?.phone ?? (user.phone.startsWith("account:") ? "" : user.phone),
    whatsappId: linkedIdentity?.externalId ?? (user.whatsappId.startsWith("account:") ? "" : user.whatsappId),
    timezone: user.timezone,
    provider: linkedIdentity?.provider === "meta" ? "meta" : linkedIdentity?.provider === "telegram" ? "telegram" : "evolution",
    isActive: user.isActive,
  };
}

function UserEditor({
  user,
  open,
  onOpenChange,
  onSaved,
}: {
  user: UserRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (user: UserRow) => void;
}) {
  const [form, setForm] = useState<UserForm | null>(user ? formFromUser(user) : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setForm(user ? formFromUser(user) : null);
    setError("");
    setSaved(false);
  }, [user]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !form) return;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const updated = await adminFetch<UserRow>(`users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: form.name, timezone: form.timezone, isActive: form.isActive,
          ...(form.whatsappId ? { whatsappId: form.whatsappId, phone: form.phone || undefined, provider: form.provider } : {}),
          ...(user.customerAccount ? { accountStatus: form.accountStatus, trialEndsAt: form.trialEndsAt ? `${form.trialEndsAt}T23:59:59-03:00` : undefined } : {}),
        }),
      });
      setSaved(true);
      onSaved(updated);
      setForm(formFromUser(updated));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar o vínculo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-lg">
        <SheetHeader className="border-b">
          <SheetTitle>Vínculo do usuário</SheetTitle>
          <SheetDescription>Atualize a identidade usada para separar agenda, memória e lembretes em cada canal.</SheetDescription>
        </SheetHeader>
        {form && user ? (
          <form className="flex flex-1 flex-col" onSubmit={submit}>
            <div className="flex-1 p-4">
              <FieldGroup>
                {user.customerAccount ? <>
                  <Field><FieldLabel htmlFor="account-status">Situação da conta</FieldLabel>
                    <select id="account-status" className="h-10 rounded-md border bg-card px-3" value={form.accountStatus} onChange={(event) => setForm({ ...form, accountStatus: event.target.value as UserForm["accountStatus"] })}>
                      <option value="PENDING_PAYMENT">Aguardando assinatura</option><option value="TRIAL">Em teste</option><option value="ACTIVE">Assinante ativo</option><option value="PAST_DUE">Pagamento pendente</option><option value="SUSPENDED">Suspenso</option><option value="CANCELLED">Cancelado</option>
                    </select>
                    <FieldDescription>Controle manual da assinatura. Contas bloqueadas não usam a IA nem recebem avisos.</FieldDescription>
                  </Field>
                  {form.accountStatus === "TRIAL" ? <Field><FieldLabel htmlFor="trial-end">Teste até</FieldLabel><Input id="trial-end" type="date" value={form.trialEndsAt} onChange={(event) => setForm({ ...form, trialEndsAt: event.target.value })} required /></Field> : null}
                </> : null}
                <Field>
                  <FieldLabel htmlFor="user-name">Nome</FieldLabel>
                  <Input id="user-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Como a LIA deve chamar esta pessoa" />
                  <FieldDescription>Novos clientes precisam criar a conta e enviar o código de vínculo para liberar a assistente.</FieldDescription>
                </Field>

                <Field>
                  <FieldLabel>Canal vinculado</FieldLabel>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    value={form.provider}
                    onValueChange={(value) => {
                      if (value === "meta" || value === "evolution" || value === "telegram") setForm({ ...form, provider: value });
                    }}
                    aria-label="Canal de mensagens"
                  >
                    <ToggleGroupItem value="evolution">Evolution</ToggleGroupItem>
                    <ToggleGroupItem value="meta">Meta oficial</ToggleGroupItem>
                    <ToggleGroupItem value="telegram">Telegram</ToggleGroupItem>
                  </ToggleGroup>
                </Field>

                <Field>
                  <FieldLabel htmlFor="user-phone">{form.provider === "telegram" ? "ID do chat privado" : "Número do WhatsApp"}</FieldLabel>
                  <Input id="user-phone" inputMode="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="5511999999999" />
                  <FieldDescription>{form.provider === "telegram" ? "Use o chat_id numérico recebido no webhook do bot." : "Use código do país e DDD. Exemplo: 5511999999999."}</FieldDescription>
                </Field>

                <Field>
                  <FieldLabel htmlFor="user-whatsapp-id">{form.provider === "telegram" ? "ID do usuário no Telegram" : "Identificador recebido no webhook"}</FieldLabel>
                  <Input id="user-whatsapp-id" inputMode="numeric" value={form.whatsappId} onChange={(event) => setForm({ ...form, whatsappId: event.target.value.replace(/\D/g, "") })} />
                  <FieldDescription>A IA nunca altera este valor; somente o servidor e um administrador principal podem vinculá-lo.</FieldDescription>
                </Field>

                <Field>
                  <FieldLabel htmlFor="user-timezone">Fuso horário</FieldLabel>
                  <Input id="user-timezone" value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} placeholder="America/Sao_Paulo" />
                </Field>

                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="user-active">Acesso ativo</FieldLabel>
                    <FieldDescription>Ao pausar, a LIA não processará pedidos desta identidade.</FieldDescription>
                  </FieldContent>
                  <Switch id="user-active" checked={form.isActive} onCheckedChange={(checked) => setForm({ ...form, isActive: checked })} />
                </Field>

                {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
                {saved ? <p className="flex items-center gap-2 text-sm text-success-foreground"><CheckCircle2 className="size-4" aria-hidden="true" />Vínculo salvo e pronto para o próximo contato.</p> : null}
              </FieldGroup>
            </div>
            <SheetFooter className="border-t">
              <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="size-4" aria-hidden="true" />
                Alterações ficam registradas na auditoria administrativa.
              </div>
              <Button type="submit" disabled={saving}>
                <Save data-icon="inline-start" />
                {saving ? "Salvando…" : "Salvar vínculo"}
              </Button>
            </SheetFooter>
          </form>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

export function UsersPage() {
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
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

  function editUser(user: UserRow) {
    setSelectedUser(user);
    setEditorOpen(true);
  }

  function updateSavedUser(updated: UserRow) {
    setSelectedUser(updated);
    setUsers((current) => current?.map((user) => user.id === updated.id ? updated : user) ?? null);
  }

  return (
    <>
      <div className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="font-display text-4xl font-medium tracking-[-0.045em] text-foreground">Usuários</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">Contas comerciais, vínculos individuais do WhatsApp e Telegram e isolamento dos dados pessoais.</p>
        </div>
        <Button variant="outline" onClick={() => void loadUsers(query)}><RefreshCw data-icon="inline-start" />Atualizar</Button>
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="border-b px-5 py-5">
          <CardTitle>Base de usuários</CardTitle>
          <CardDescription>Cada identidade possui agenda, tarefas, lembretes e memória separados.</CardDescription>
          <CardAction>
            <form className="relative w-full md:w-64" onSubmit={(event) => { event.preventDefault(); void loadUsers(query); }}>
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder="Buscar nome ou telefone" aria-label="Buscar nome ou telefone" />
            </form>
          </CardAction>
        </CardHeader>

        {error ? (
          <CardContent className="p-5"><p role="alert" className="text-sm text-destructive">{error}</p></CardContent>
        ) : users === null ? (
          <CardContent className="grid min-h-[280px] place-items-center p-5 text-sm text-muted-foreground">Carregando usuários…</CardContent>
        ) : users.length === 0 ? (
          <CardContent className="grid min-h-[220px] place-items-center p-5 text-sm text-muted-foreground">Nenhum usuário encontrado.</CardContent>
        ) : (
          <CardContent className="px-0">
            <Table className="min-w-[980px]">
              <TableHeader className="bg-muted/70">
                <TableRow>
                  <TableHead className="h-11 px-5">Usuário</TableHead>
                  <TableHead className="h-11 px-5">Canal</TableHead>
                  <TableHead className="h-11 px-5">Cadastro</TableHead>
                  <TableHead className="h-11 px-5">Status</TableHead>
                  <TableHead className="h-11 px-5">Último contato</TableHead>
                  <TableHead className="h-11 px-5">Organização</TableHead>
                  <TableHead className="h-11 px-5" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => {
                  const channel = user.whatsappIdentities.find((identity) => ["telegram", "meta", "evolution"].includes(identity.provider));
                  return (
                    <TableRow key={user.id}>
                      <TableCell className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <span className="grid size-9 place-items-center rounded-full bg-secondary font-semibold text-secondary-foreground"><UserRound className="size-4" aria-hidden="true" /></span>
                          <div><p className="font-semibold text-foreground">{user.name ?? "Nome pendente"}</p><p className="text-[11px] text-muted-foreground">{user.customerAccount?.email ?? `Contato ${user.id.slice(0, 8)}`}</p></div>
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-4">
                        <p className="font-medium text-foreground">{channel?.phone ?? (user.customerAccount ? "Aguardando vínculo" : user.phone)}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{channel?.provider === "meta" ? "Meta oficial" : channel?.provider === "evolution" ? "Evolution" : channel?.provider === "telegram" ? "Telegram" : "Cadastro anterior"}</p>
                      </TableCell>
                      <TableCell className="px-5 py-4"><div className="flex flex-wrap gap-2"><Badge variant={user.customerAccount ? "success" : "pending"}>{user.customerAccount ? "Conta criada" : user.onboardingCompletedAt ? "Legado" : "Não vinculado"}</Badge>{user.customerAccount ? <Badge variant={user.customerAccount.status === "ACTIVE" || user.customerAccount.status === "TRIAL" ? "secondary" : "warning"}>{user.customerAccount.status === "PENDING_PAYMENT" ? "Aguardando assinatura" : user.customerAccount.status === "TRIAL" ? "Teste" : user.customerAccount.status === "ACTIVE" ? "Assinante" : user.customerAccount.status === "PAST_DUE" ? "Pagamento pendente" : user.customerAccount.status === "SUSPENDED" ? "Suspenso" : "Cancelado"}</Badge> : null}</div></TableCell>
                      <TableCell className="px-5 py-4"><Badge variant={user.isActive ? "success" : "warning"}>{user.isActive ? "Ativo" : "Pausado"}</Badge></TableCell>
                      <TableCell className="px-5 py-4 text-xs text-muted-foreground">{formatDate(user.lastSeenAt)}</TableCell>
                      <TableCell className="px-5 py-4 text-xs text-muted-foreground">{user._count.appointments} compromissos · {user._count.tasks} tarefas</TableCell>
                      <TableCell className="px-5 py-4">
                        <Button variant="outline" size="sm" onClick={() => editUser(user)}><Pencil data-icon="inline-start" />Editar vínculo</Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        )}

        <CardFooter className="justify-between border-t px-5 py-4">
          <span className="flex items-center gap-2 text-xs text-muted-foreground"><Link2 className="size-4" aria-hidden="true" />Novos contatos só acessam a IA após criar e vincular a conta</span>
          <span className="font-mono text-[9px] text-muted-foreground">{users ? `${users.length} registros` : "Consultando…"}</span>
        </CardFooter>
      </Card>

      <UserEditor user={selectedUser} open={editorOpen} onOpenChange={setEditorOpen} onSaved={updateSavedUser} />
    </>
  );
}
