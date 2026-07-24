"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState, useTransition } from "react";
import { LiaLogo } from "@/components/brand/lia-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { portalFetch } from "@/lib/portal-api";
import { savePortalSession, type PortalSession } from "@/lib/portal-session";

export default function PersonalLoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function submit(event: FormEvent) { event.preventDefault(); setError(""); startTransition(async () => { try { const session = await portalFetch<PortalSession>("auth/dev-login", { method: "POST", body: JSON.stringify({ identifier }) }); savePortalSession(session); router.replace("/app"); } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível abrir seu espaço."); } }); }
  return <main className="grid min-h-screen place-items-center bg-background px-5 py-10"><div className="w-full max-w-md"><LiaLogo className="mx-auto mb-10" /><Card><CardHeader><CardTitle className="font-display text-3xl tracking-[-0.04em]">Seu espaço pessoal</CardTitle><CardDescription>Entre com o número associado ao seu WhatsApp para visualizar sua agenda e suas tarefas.</CardDescription></CardHeader><CardContent><form onSubmit={submit} className="space-y-5"><div><label htmlFor="identifier" className="mb-2 block text-sm font-semibold">Número do WhatsApp</label><Input id="identifier" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="5511999990000" required autoComplete="tel" /></div>{error ? <p role="alert" className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-foreground">{error}</p> : null}<Button className="w-full" type="submit" disabled={pending}>{pending ? "Verificando…" : "Entrar no meu espaço"}</Button><p className="text-center font-mono text-[10px] leading-5 text-muted-foreground">Modo de acesso local. Em produção, o link será entregue pela própria LIA no WhatsApp.</p></form></CardContent></Card></div></main>;
}
