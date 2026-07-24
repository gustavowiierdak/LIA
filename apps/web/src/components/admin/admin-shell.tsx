"use client";

import Link from "next/link";
import { Bell, Bot, CalendarDays, ChevronDown, Gauge, LayoutDashboard, Menu, Search, Settings, Sparkles, Users, Waypoints } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LiaLogo } from "@/components/brand/lia-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { clearAdminSession, getAdminSession, type AdminSession } from "@/lib/admin-session";
import { adminFetch } from "@/lib/admin-api";
import { cn } from "@/lib/utils";

const navigation = [
  { href: "/admin", label: "Visão geral", icon: LayoutDashboard },
  { href: "/admin/users", label: "Usuários", icon: Users },
  { href: "/admin/actions", label: "Ações da IA", icon: Bot },
  { href: "/admin/reminders", label: "Lembretes", icon: Bell },
  { href: "/admin/operations", label: "Operação", icon: Gauge },
  { href: "/admin/personality", label: "Personalidade", icon: Sparkles },
  { href: "/admin/settings", label: "Configurações", icon: Settings },
];

function NavigationLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-1" aria-label="Navegação principal">
      {navigation.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-semibold transition-colors",
              active ? "bg-primary text-primary-foreground" : "text-sand-muted hover:bg-white/[0.06] hover:text-cream",
            )}
          >
            <Icon className="size-5" strokeWidth={1.8} aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function ChannelStatus() {
  const [provider, setProvider] = useState<"meta" | "evolution">("meta");

  useEffect(() => {
    void adminFetch<{ provider: "meta" | "evolution" }>("integrations")
      .then((integration) => setProvider(integration.provider))
      .catch(() => undefined);
  }, []);

  return (
    <div className="rounded-md border border-white/15 bg-white/[0.035] p-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-cream">
        <span className="size-2 rounded-full bg-brand-soft shadow-[0_0_0_4px_rgba(95,158,134,0.12)]" />
        Canal conectado
      </div>
      <p className="mt-1.5 font-mono text-[10px] text-sand-muted">WhatsApp · {provider === "evolution" ? "Evolution API" : "Meta Cloud API"}</p>
    </div>
  );
}

function SidebarContent({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <div className="flex min-h-full flex-col px-4 py-6">
      <LiaLogo inverse className="mb-10 px-1" />
      <NavigationLinks pathname={pathname} onNavigate={onNavigate} />
      <div className="mt-auto pt-8">
        <ChannelStatus />
        <p className="mt-4 flex items-center gap-2 px-1 font-mono text-[9px] uppercase tracking-[0.14em] text-sand-muted/70">
          <Waypoints className="size-3.5" aria-hidden="true" />
          operação em tempo real
        </p>
      </div>
    </div>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<AdminSession | null>(null);
  const [ready, setReady] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const saved = getAdminSession();
    if (!saved) router.replace("/login");
    else setSession(saved);
    setReady(true);
  }, [router]);

  if (!ready || !session) {
    return (
      <main className="grid min-h-screen place-items-center bg-background">
        <div className="flex flex-col items-center gap-4 text-sm text-muted-foreground">
          <LiaLogo />
          <span>Verificando acesso…</span>
        </div>
      </main>
    );
  }

  function signOut() {
    clearAdminSession();
    router.replace("/login");
  }

  return (
    <div className="min-h-screen bg-background lg:grid lg:grid-cols-[264px_minmax(0,1fr)]">
      <aside className="hidden min-h-screen bg-graphite lg:block">
        <div className="sticky top-0 h-screen">
          <SidebarContent pathname={pathname} />
        </div>
      </aside>

      <main className="min-w-0">
        <header className="sticky top-0 z-20 flex h-20 items-center justify-between border-b bg-background/95 px-5 backdrop-blur lg:px-8">
          <div className="flex items-center gap-3 lg:hidden">
            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Abrir menu">
                  <Menu aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[280px] border-r-0 bg-graphite p-0 text-cream sm:max-w-[280px]">
                <SheetHeader className="sr-only">
                  <SheetTitle>Menu de navegação</SheetTitle>
                  <SheetDescription>Acesse as áreas administrativas da LIA.</SheetDescription>
                </SheetHeader>
                <SidebarContent pathname={pathname} onNavigate={() => setMobileMenuOpen(false)} />
              </SheetContent>
            </Sheet>
            <LiaLogo compact />
          </div>

          <label className="relative hidden w-full max-w-md lg:block">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input className="pl-9" placeholder="Buscar usuário ou telefone" aria-label="Buscar usuário ou telefone" />
          </label>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2 pr-2 font-mono text-[11px] text-muted-foreground xl:flex">
              <CalendarDays className="size-4" aria-hidden="true" />
              Terça · 22 jul
            </div>
            <Button variant="ghost" size="icon" className="relative" aria-label="Notificações">
              <Bell aria-hidden="true" />
              <Badge variant="success" className="absolute -right-1 -top-1 min-w-4 px-1 py-0 font-mono text-[8px]">3</Badge>
            </Button>
            <div className="hidden h-8 border-l sm:block" />
            <Button variant="ghost" className="h-auto gap-3 px-2 py-1.5" onClick={signOut} title="Sair">
              <span className="grid size-9 place-items-center rounded-full bg-secondary text-sm font-bold text-secondary-foreground">
                {session.name.slice(0, 2).toUpperCase()}
              </span>
              <span className="hidden text-left sm:block">
                <span className="block text-sm font-semibold">{session.name}</span>
                <span className="block font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">{session.role.replace("_", " ")}</span>
              </span>
              <ChevronDown className="hidden sm:block" aria-hidden="true" />
            </Button>
          </div>
        </header>
        <div className="px-5 py-7 lg:px-8 lg:py-9">{children}</div>
      </main>
    </div>
  );
}
