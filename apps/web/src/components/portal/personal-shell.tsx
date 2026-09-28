"use client";

import { CalendarDays, LogOut, Menu } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LiaLogo } from "@/components/brand/lia-logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { clearPortalSession, getPortalSession, type PortalSession } from "@/lib/portal-session";

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return <nav className="flex items-center gap-1" aria-label="Navegação pessoal"><a href="#hoje" onClick={onNavigate} className="rounded-md bg-secondary px-3 py-2 text-sm font-semibold text-secondary-foreground">Hoje</a><a href="#agenda" onClick={onNavigate} className="rounded-md px-3 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground">Agenda</a><a href="#historico" onClick={onNavigate} className="rounded-md px-3 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground">Histórico</a></nav>;
}

export function PersonalShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<PortalSession | null>(null);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const publicPath = pathname === "/app/login" || pathname === "/app/register" || pathname === "/app/access";
  useEffect(() => {
    if (publicPath) { setReady(true); return; }
    const saved = getPortalSession();
    if (!saved) router.replace("/app/login"); else setSession(saved);
    setReady(true);
  }, [publicPath, router]);
  if (publicPath) return <>{children}</>;
  if (!ready || !session) return <main className="grid min-h-screen place-items-center bg-background"><div className="flex flex-col items-center gap-4 text-sm text-muted-foreground"><LiaLogo /><span>Preparando seu espaço…</span></div></main>;
  async function signOut() {
    await fetch("/api/portal/auth/logout", { method: "POST" });
    clearPortalSession(); setSession(null); router.replace("/app/login");
  }
  return <div className="min-h-screen bg-background"><header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur"><div className="mx-auto flex h-[76px] max-w-[1320px] items-center justify-between gap-4 px-5 lg:px-8"><div className="flex items-center gap-6"><LiaLogo compact /><div className="hidden md:block"><Navigation /></div></div><div className="flex items-center gap-2"><div className="hidden items-center gap-2 pr-3 font-mono text-[10px] text-muted-foreground lg:flex"><CalendarDays className="size-4" aria-hidden="true" />{new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "2-digit", month: "short" }).format(new Date())}</div><Button variant="ghost" size="icon" onClick={signOut} aria-label="Sair"><LogOut aria-hidden="true" /></Button><div className="md:hidden"><Sheet open={menuOpen} onOpenChange={setMenuOpen}><SheetTrigger asChild><Button variant="outline" size="icon" aria-label="Abrir menu"><Menu aria-hidden="true" /></Button></SheetTrigger><SheetContent side="right" className="w-[280px] bg-card"><SheetHeader><SheetTitle>Seu espaço</SheetTitle><SheetDescription>Navegue pela sua organização pessoal.</SheetDescription></SheetHeader><div className="px-5"><Navigation onNavigate={() => setMenuOpen(false)} /></div></SheetContent></Sheet></div></div></div></header><main className="mx-auto max-w-[1320px] px-5 py-8 lg:px-8 lg:py-10">{children}</main></div>;
}
