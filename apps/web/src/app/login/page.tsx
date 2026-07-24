"use client";

import { LockKeyhole, MessageCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { LiaLogo } from "@/components/brand/lia-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { saveAdminSession } from "@/lib/admin-session";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) {
        setError(response.status === 401 ? "E-mail ou senha inválidos." : "Não foi possível iniciar a sessão. Tente novamente.");
        return;
      }
      const result = await response.json();
      saveAdminSession({ accessToken: result.accessToken, name: result.admin.name, role: result.admin.role });
      router.replace("/admin");
    } catch {
      setError("O serviço está temporariamente indisponível. Tente novamente.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[1.05fr_0.95fr]">
      <section className="hidden border-r bg-card px-12 py-10 lg:flex lg:flex-col xl:px-20 xl:py-14">
        <LiaLogo markClassName="size-12 text-3xl" />
        <div className="my-auto max-w-xl">
          <div className="mb-8 h-0.5 w-10 bg-terracotta" />
          <h1 className="font-display text-6xl font-medium leading-[1.02] tracking-[-0.055em] text-foreground xl:text-7xl">Organização,<br />sem ruído.</h1>
          <p className="mt-7 max-w-md text-base leading-7 text-muted-foreground">A operação da sua assistente pessoal, clara e sob controle em um único lugar.</p>
        </div>
        <div className="flex items-center gap-3 text-sm font-semibold text-primary">
          <MessageCircle className="size-5" strokeWidth={1.8} aria-hidden="true" />
          WhatsApp conectado
        </div>
      </section>

      <section className="grid place-items-center px-5 py-10 sm:px-10">
        <Card className="w-full max-w-md gap-0 py-0 shadow-[0_18px_50px_rgba(32,33,30,0.08)]">
          <CardHeader className="gap-2 border-b px-6 py-7 sm:px-8 sm:py-8">
            <LiaLogo className="mb-5 lg:hidden" />
            <CardTitle className="font-display text-3xl font-medium tracking-[-0.04em]">Acesso administrativo</CardTitle>
            <CardDescription className="max-w-sm leading-6">Entre para acompanhar a operação da sua assistente pessoal.</CardDescription>
          </CardHeader>
          <CardContent className="px-6 py-7 sm:px-8 sm:py-8">
            <form onSubmit={submit}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="email">E-mail</FieldLabel>
                  <Input id="email" name="email" type="email" autoComplete="email" required placeholder="voce@empresa.com" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="password">Senha</FieldLabel>
                  <Input id="password" name="password" type="password" autoComplete="current-password" required minLength={8} placeholder="Sua senha" />
                </Field>
                {error ? <FieldError>{error}</FieldError> : null}
                <Button className="w-full" size="lg" type="submit" disabled={isSubmitting}>
                  <LockKeyhole data-icon="inline-start" />
                  {isSubmitting ? "Entrando…" : "Entrar"}
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
