"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { adminFetch } from "@/lib/admin-api";

type Proactivity = "DISCREET" | "BALANCED" | "PROACTIVE";

type AssistantProfile = {
  displayName: string;
  styleInstructions: string;
  proactivity: Proactivity;
  dailyBriefingEnabled: boolean;
  dailyBriefingHour: number;
};

const proactivityLabels: Record<Proactivity, string> = {
  DISCREET: "Discreta",
  BALANCED: "Equilibrada",
  PROACTIVE: "Proativa",
};

export function AssistantProfileForm() {
  const [profile, setProfile] = useState<AssistantProfile | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [styleInstructions, setStyleInstructions] = useState("");
  const [proactivity, setProactivity] = useState<Proactivity>("BALANCED");
  const [dailyBriefingEnabled, setDailyBriefingEnabled] = useState(true);
  const [dailyBriefingHour, setDailyBriefingHour] = useState("8");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const applyProfile = useCallback((value: AssistantProfile) => {
    setProfile(value);
    setDisplayName(value.displayName);
    setStyleInstructions(value.styleInstructions);
    setProactivity(value.proactivity);
    setDailyBriefingEnabled(value.dailyBriefingEnabled);
    setDailyBriefingHour(String(value.dailyBriefingHour));
  }, []);

  const loadProfile = useCallback(async () => {
    setError("");
    try {
      applyProfile(await adminFetch<AssistantProfile>("assistant-profile"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a personalidade da LIA.");
    }
  }, [applyProfile]);

  useEffect(() => { void loadProfile(); }, [loadProfile]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const result = await adminFetch<AssistantProfile>("assistant-profile", {
        method: "PATCH",
        body: JSON.stringify({ displayName, styleInstructions, proactivity, dailyBriefingEnabled, dailyBriefingHour: Number(dailyBriefingHour) }),
      });
      applyProfile(result);
      setMessage("Personalidade salva. As próximas conversas, lembretes e resumos já usarão esse estilo.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar a personalidade da LIA.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="mt-6" onSubmit={submit}>
      <FieldGroup>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="assistant-display-name">Nome da assistente</FieldLabel>
              <Input id="assistant-display-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="LIA" maxLength={40} required />
              <FieldDescription>Nome que a assistente usa ao se apresentar.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="assistant-style">Como a LIA deve falar</FieldLabel>
              <Textarea id="assistant-style" value={styleInstructions} onChange={(event) => setStyleInstructions(event.target.value)} placeholder="Ex.: acolhedora, direta, use emojis discretos..." rows={5} maxLength={1500} required />
              <FieldDescription>Define apenas o tom da conversa. Regras de segurança, dados e ações continuam protegidos pelo servidor.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel>Nível de iniciativa</FieldLabel>
              <ToggleGroup type="single" value={proactivity} onValueChange={(value) => { if (value) setProactivity(value as Proactivity); }} variant="outline" className="justify-start">
                {(["DISCREET", "BALANCED", "PROACTIVE"] as const).map((option) => <ToggleGroupItem key={option} value={option} aria-label={proactivityLabels[option]}>{proactivityLabels[option]}</ToggleGroupItem>)}
              </ToggleGroup>
              <FieldDescription>{proactivity === "DISCREET" ? "Responde com objetividade e só sugere ações quando solicitado." : proactivity === "PROACTIVE" ? "Além de responder, propõe próximos passos e destaca prioridades." : "Equilibra objetividade com sugestões úteis quando houver contexto."}</FieldDescription>
            </Field>
            <Field orientation="horizontal" className="rounded-md border bg-muted/40 p-4">
              <Switch id="daily-briefing-enabled" checked={dailyBriefingEnabled} onCheckedChange={setDailyBriefingEnabled} />
              <FieldContent>
                <FieldLabel htmlFor="daily-briefing-enabled">Resumo diário proativo</FieldLabel>
                <FieldDescription>Envia agenda e prioridades no horário escolhido, respeitando o fuso de cada usuário.</FieldDescription>
              </FieldContent>
              <Input aria-label="Horário do resumo diário" className="w-20" type="number" min="0" max="23" value={dailyBriefingHour} onChange={(event) => setDailyBriefingHour(event.target.value)} disabled={!dailyBriefingEnabled} />
              <span className="text-sm text-muted-foreground">h</span>
            </Field>
          </FieldGroup>
          <div className="flex flex-col gap-3 rounded-md border bg-muted/40 p-4">
            <div className="flex items-center gap-2"><Sparkles className="size-4 text-primary" aria-hidden="true" /><p className="text-sm font-medium text-foreground">Prévia no WhatsApp</p></div>
            <div className="flex flex-col gap-4 rounded-md bg-background p-3 text-sm leading-6 text-foreground shadow-sm">
              <p>☀️ <strong>Bom dia!</strong></p>
              <p>Você tem 1 compromisso hoje:</p>
              <div><p>📅 <strong>Reunião de alinhamento</strong></p><p>🕒 15h00</p></div>
              <p>Quer que eu te lembre 15 minutos antes?</p>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">A prévia usa dados de exemplo. A LIA sempre monta o conteúdo com os compromissos e tarefas reais do usuário.</p>
          </div>
        </div>
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        {message ? <Badge variant="success" className="w-fit">{message}</Badge> : null}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={saving || profile === null}><Save data-icon="inline-start" />{saving ? "Salvando…" : "Salvar personalidade"}</Button>
          <Button type="button" variant="outline" disabled={saving} onClick={() => void loadProfile()}><RefreshCw data-icon="inline-start" />Recarregar</Button>
        </div>
      </FieldGroup>
    </form>
  );
}
