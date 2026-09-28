"use client";

import { ArrowRight, LockKeyhole, Mail, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState, useTransition } from "react";
import { LiaLogo } from "@/components/brand/lia-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { portalFetch } from "@/lib/portal-api";
import { savePortalSession, type PortalSession } from "@/lib/portal-session";

type Registration = PortalSession;

export default function PersonalRegisterPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [timezone, setTimezone] = useState("America/Sao_Paulo");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      try {
        const result = await portalFetch<Registration>("auth/register", {
          method: "POST",
          body: JSON.stringify({ name, email, password, timezone }),
        });
        savePortalSession(result);
        router.replace("/app/subscription");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Não foi possível criar sua conta.");
      }
    });
  }


  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-5 py-10">
      <div className="pointer-events-none absolute -left-28 top-16 size-80 rounded-full bg-brand-soft/70 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 bottom-0 size-72 rounded-full bg-terracotta-soft/40 blur-3xl" />
      <div className="relative w-full max-w-lg">
        <LiaLogo className="mx-auto mb-10" />
          <Card className="shadow-xl shadow-foreground/[0.04]">
            <CardHeader>
              <CardTitle className="font-display text-3xl tracking-[-0.04em]">Comece com a LIA</CardTitle>
              <CardDescription>Crie sua conta, ative sua assinatura e comece a conversar com a LIA pelo Telegram. Sua agenda e memória ficam separadas das outras contas.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <div>
                  <label htmlFor="name" className="mb-2 block text-sm font-semibold">Como devemos chamar você?</label>
                  <div className="relative"><UserRound className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id="name" className="pl-10" value={name} onChange={(event) => setName(event.target.value)} placeholder="Seu nome" minLength={2} required autoComplete="name" /></div>
                </div>
                <div>
                  <label htmlFor="email" className="mb-2 block text-sm font-semibold">E-mail</label>
                  <div className="relative"><Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id="email" className="pl-10" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="voce@exemplo.com" required autoComplete="email" /></div>
                </div>
                <div>
                  <label htmlFor="password" className="mb-2 block text-sm font-semibold">Senha</label>
                  <div className="relative"><LockKeyhole className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id="password" className="pl-10" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="No mínimo 10 caracteres" minLength={10} required autoComplete="new-password" /></div>
                </div>
                <div>
                  <label htmlFor="timezone" className="mb-2 block text-sm font-semibold">Fuso horário</label>
                  <Input id="timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} required />
                </div>
                {error ? <p role="alert" className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-foreground">{error}</p> : null}
                <Button className="w-full" size="lg" type="submit" disabled={pending}>
                  {pending ? "Criando seu espaço…" : "Criar minha conta"}
                  {!pending ? <ArrowRight aria-hidden="true" /> : null}
                </Button>
                <p className="text-center text-sm text-muted-foreground">Já tem uma conta? <Link className="font-semibold text-primary hover:underline" href="/app/login">Entrar</Link></p>
              </form>
            </CardContent>
          </Card>
      </div>
    </main>
  );
}
