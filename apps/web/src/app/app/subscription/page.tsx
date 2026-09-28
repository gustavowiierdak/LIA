"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, CreditCard, Send, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { portalFetch } from "@/lib/portal-api";

type Billing = { configured: boolean; allowed: boolean; status: string; accessUntil: string | null; canManage: boolean };
type Account = { email: string; linked: boolean };

export default function SubscriptionPage() {
  const [billing, setBilling] = useState<Billing | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [telegram, setTelegram] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [b, a] = await Promise.all([portalFetch<Billing>("billing"), portalFetch<Account>("account")]);
      setBilling(b); setAccount(a); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível carregar sua conta."); }
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const interval = window.setInterval(refresh, 10000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); };
  }, [load]);
  async function action(path: string) {
    setBusy(true); setError("");
    try {
      const result = await portalFetch<{ url: string }>(path, { method: "POST" });
      const url = new URL(result.url);
      if (url.protocol !== "https:") throw new Error("Link de ativação inválido.");
      if (path === "account/telegram-link") {
        if (url.hostname !== "t.me") throw new Error("Link do Telegram inválido.");
        setTelegram(result.url);
      } else {
        if (!["checkout.stripe.com", "billing.stripe.com"].includes(url.hostname)) throw new Error("Link de pagamento inválido.");
        window.location.assign(result.url);
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível continuar."); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto max-w-2xl space-y-6 py-6">
    <div><p className="mb-2 text-sm font-semibold text-primary">SEU ESPAÇO PESSOAL</p><h1 className="font-display text-4xl tracking-tight">Sua LIA, no Telegram.</h1><p className="mt-3 text-muted-foreground">Organize sua rotina em uma conversa. Complete os passos abaixo para começar.</p></div>
    {error ? <p role="alert" className="rounded-lg border p-4 text-destructive">{error}</p> : null}
    {!billing ? <Button variant="outline" onClick={() => void load()}>Carregar minha conta</Button> : <>
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><Check className="size-5 text-primary" />1. Conta criada</CardTitle><CardDescription>{account?.email}</CardDescription></CardHeader></Card>
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><CreditCard className="size-5 text-primary" />2. {billing.allowed ? "Acesso liberado" : "Ative sua assinatura"}</CardTitle><CardDescription>{billing.allowed ? "Sua conta já pode usar a assistente." : "O acesso é liberado após a confirmação do pagamento pela Stripe."}</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {billing.accessUntil ? <p className="text-sm">Período pago até {new Date(billing.accessUntil).toLocaleDateString("pt-BR")}.</p> : null}
          {!billing.configured && !billing.allowed ? <p className="rounded-lg bg-muted p-4 text-sm">As assinaturas ainda não estão abertas. Sua conta foi criada, mas o pagamento aguarda a configuração da Stripe.</p> : null}
          {!billing.allowed && (!billing.canManage || billing.status === "PENDING_PAYMENT" || billing.status === "CANCELLED") ? <Button disabled={busy || !billing.configured || billing.status === "SUSPENDED"} onClick={() => void action("billing/checkout")}>{busy ? "Preparando…" : "Ver plano e assinar na Stripe"}</Button> : null}
          {billing.canManage ? <Button variant="outline" disabled={busy || !billing.configured} onClick={() => void action("billing/manage")}>Gerenciar assinatura</Button> : null}
          <p className="text-xs text-muted-foreground">Preço e periodicidade são apresentados antes de confirmar a contratação. Não armazenamos os dados do cartão.</p>
        </CardContent></Card>
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><Send className="size-5 text-primary" />3. {account?.linked ? "Telegram conectado" : "Comece no Telegram"}</CardTitle><CardDescription>{account?.linked ? "A LIA já reconhece sua conta e mantém seu histórico pessoal." : "Abra o bot pelo link seguro e toque em Iniciar. Não precisa cadastrar WhatsApp nem copiar códigos."}</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          <Button disabled={!billing.allowed || busy} onClick={() => void action("account/telegram-link")}>{busy ? "Preparando…" : "Preparar acesso ao Telegram"}</Button>
          {telegram ? <p><a className="inline-flex rounded-lg bg-primary px-5 py-3 font-semibold text-primary-foreground" href={telegram} target="_blank" rel="noopener noreferrer">Abrir LIA no Telegram →</a><span className="mt-2 block text-xs text-muted-foreground">Link pessoal válido por 15 minutos. Não compartilhe.</span></p> : null}
          {billing.allowed ? <p><Link href="/app" className="font-semibold text-primary underline">Abrir meu painel</Link></p> : null}
        </CardContent></Card>
    </>}
    <Button variant="ghost" onClick={() => void load()}><RefreshCw className="size-4" />Atualizar status</Button>
  </div>;
}
