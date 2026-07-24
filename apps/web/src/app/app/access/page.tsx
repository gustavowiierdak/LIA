"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LiaLogo } from "@/components/brand/lia-logo";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { savePortalSession, type PortalSession } from "@/lib/portal-session";

export default function PortalAccessPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) { setError("O link de acesso está incompleto."); return; }
    void fetch("/api/portal/auth/redeem", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) })
      .then(async (response) => { if (!response.ok) { const body = await response.json().catch(() => null) as { message?: string } | null; throw new Error(body?.message ?? "Este link expirou ou já foi utilizado."); } return response.json() as Promise<PortalSession>; })
      .then((session) => { savePortalSession(session); router.replace("/app"); })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Não foi possível abrir seu espaço."));
  }, [router]);
  return <main className="grid min-h-screen place-items-center bg-background px-5"><div className="w-full max-w-md"><LiaLogo className="mx-auto mb-10" /><Card><CardHeader><CardTitle className="font-display text-2xl tracking-[-0.04em]">Abrindo seu espaço…</CardTitle><CardDescription>{error || "A LIA está validando seu link pessoal."}</CardDescription></CardHeader></Card></div></main>;
}
