"use client";

import { ArrowRight, LockKeyhole, Mail } from "lucide-react";
import Link from "next/link";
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      try {
        const session = await portalFetch<PortalSession>("auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        savePortalSession(session);
        router.replace("/app/subscription");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Não foi possível entrar na sua conta.");
      }
    });
  }

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-background px-5 py-10">
      <div className="pointer-events-none absolute -left-28 top-16 size-80 rounded-full bg-brand-soft/70 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 bottom-0 size-72 rounded-full bg-terracotta-soft/40 blur-3xl" />
      <div className="relative w-full max-w-md">
        <LiaLogo className="mx-auto mb-10" />
        <Card className="shadow-xl shadow-foreground/[0.04]">
          <CardHeader>
            <CardTitle className="font-display text-3xl tracking-[-0.04em]">Bem-vindo de volta</CardTitle>
            <CardDescription>Entre para acompanhar tudo que a LIA está organizando para você.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-5">
              <div>
                <label htmlFor="email" className="mb-2 block text-sm font-semibold">E-mail</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input id="email" className="pl-10" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="voce@exemplo.com" required autoComplete="email" />
                </div>
              </div>
              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-semibold">Senha</label>
                <div className="relative">
                  <LockKeyhole className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input id="password" className="pl-10" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Sua senha" required autoComplete="current-password" />
                </div>
              </div>
              {error ? <p role="alert" className="rounded-md bg-warning-bg px-3 py-2 text-sm text-warning-foreground">{error}</p> : null}
              <Button className="w-full" size="lg" type="submit" disabled={pending}>
                {pending ? "Entrando…" : "Entrar na minha conta"}
                {!pending ? <ArrowRight aria-hidden="true" /> : null}
              </Button>
              <p className="text-center text-sm text-muted-foreground">
                Ainda não usa a LIA?{" "}
                <Link className="font-semibold text-primary hover:underline" href="/app/register">Criar minha conta</Link>
              </p>
            </form>
          </CardContent>
        </Card>
        <p className="mt-5 text-center font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Seus dados e sua memória ficam separados por conta</p>
      </div>
    </main>
  );
}
