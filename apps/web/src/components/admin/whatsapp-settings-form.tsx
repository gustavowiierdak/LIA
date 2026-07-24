"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, KeyRound, RefreshCw, Save, Send, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { adminFetch } from "@/lib/admin-api";

type WhatsAppSettings = {
  provider: "meta" | "evolution";
  meta: { configured: boolean };
  evolution: { configured: boolean; apiUrl: string; instance: string; hasApiKey: boolean; hasWebhookApiKey: boolean };
};

type Connection = { status: "idle" | "checking" | "connected" | "disconnected"; message: string };

export function WhatsAppSettingsForm({ onSaved }: { onSaved: () => void }) {
  const [settings, setSettings] = useState<WhatsAppSettings | null>(null);
  const [provider, setProvider] = useState<"meta" | "evolution">("meta");
  const [apiUrl, setApiUrl] = useState("");
  const [instance, setInstance] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [webhookApiKey, setWebhookApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [connection, setConnection] = useState<Connection>({ status: "idle", message: "Salve os dados da Evolution e teste a conexão." });

  const loadSettings = useCallback(async () => {
    setError("");
    try {
      const result = await adminFetch<WhatsAppSettings>("whatsapp-settings");
      setSettings(result);
      setProvider(result.provider);
      setApiUrl(result.evolution.apiUrl);
      setInstance(result.evolution.instance);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a configuração do WhatsApp.");
    }
  }, []);

  useEffect(() => { void loadSettings(); }, [loadSettings]);

  async function testEvolution() {
    setError("");
    setConnection({ status: "checking", message: "Testando acesso à Evolution…" });
    try {
      const result = await adminFetch<{ status: "connected" | "disconnected"; message: string }>("whatsapp-settings/test-evolution", { method: "POST" });
      setConnection(result);
    } catch (cause) {
      setConnection({ status: "disconnected", message: cause instanceof Error ? cause.message : "Não foi possível testar a Evolution." });
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const payload: Record<string, string> = { provider };
      if (provider === "evolution") {
        payload.evolutionApiUrl = apiUrl.trim();
        payload.evolutionInstance = instance.trim();
        if (apiKey.trim()) payload.evolutionApiKey = apiKey.trim();
        if (webhookApiKey.trim()) payload.evolutionWebhookApiKey = webhookApiKey.trim();
      }
      const result = await adminFetch<WhatsAppSettings>("whatsapp-settings", { method: "PATCH", body: JSON.stringify(payload) });
      setSettings(result);
      setApiKey("");
      setWebhookApiKey("");
      setMessage(provider === "evolution" ? "Evolution selecionada e configuração salva com segurança." : "Meta Cloud API selecionada como canal da LIA.");
      setConnection({ status: "idle", message: provider === "evolution" ? "Configuração salva. Teste a conexão antes de apontar o webhook." : "A Meta Cloud API é o canal ativo." });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar a configuração do WhatsApp.");
    } finally {
      setSaving(false);
    }
  }

  const evolutionStored = Boolean(settings?.evolution.hasApiKey && settings?.evolution.hasWebhookApiKey);
  const connectionVariant = connection.status === "connected" ? "success" : connection.status === "disconnected" ? "destructive" : "pending";

  return (
    <form className="mt-6" onSubmit={submit}>
      <FieldGroup>
        <Field>
          <FieldLabel>Canal ativo do WhatsApp</FieldLabel>
          <ToggleGroup type="single" variant="outline" value={provider} onValueChange={(value) => { if (value === "meta" || value === "evolution") setProvider(value); }} aria-label="Canal ativo do WhatsApp">
            <ToggleGroupItem value="meta" aria-label="Meta Cloud API"><ShieldCheck aria-hidden="true" />Meta Cloud API</ToggleGroupItem>
            <ToggleGroupItem value="evolution" aria-label="Evolution API"><Wifi aria-hidden="true" />Evolution API</ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription>A troca é aplicada às próximas mensagens e aos próximos envios de lembrete. As chaves permanecem cifradas no servidor.</FieldDescription>
        </Field>

        {provider === "evolution" ? (
          <>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="evolution-api-url">URL da Evolution</FieldLabel>
                <Input id="evolution-api-url" type="url" value={apiUrl} onChange={(event) => setApiUrl(event.target.value)} placeholder="https://evolution.suaempresa.com" required />
              </Field>
              <Field>
                <FieldLabel htmlFor="evolution-instance">Nome da instância</FieldLabel>
                <Input id="evolution-instance" value={instance} onChange={(event) => setInstance(event.target.value)} placeholder="lia" required />
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="evolution-api-key">Chave de acesso da Evolution</FieldLabel>
                <Input id="evolution-api-key" type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={settings?.evolution.hasApiKey ? "Deixe em branco para manter a chave atual" : "Cole a chave da API"} required={!settings?.evolution.hasApiKey} />
                <FieldDescription>Usada pela LIA para enviar respostas e consultar a instância.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="evolution-webhook-key">Segredo do webhook</FieldLabel>
                <Input id="evolution-webhook-key" type="password" autoComplete="new-password" value={webhookApiKey} onChange={(event) => setWebhookApiKey(event.target.value)} placeholder={settings?.evolution.hasWebhookApiKey ? "Deixe em branco para manter o segredo atual" : "Crie um segredo forte"} required={!settings?.evolution.hasWebhookApiKey} />
                <FieldDescription>Crie este segredo e configure a Evolution para enviá-lo no cabeçalho <code>apikey</code> ao chamar <code>/webhooks/evolution</code>.</FieldDescription>
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/40 p-4">
              <div className="flex items-start gap-3">
                {connection.status === "connected" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : connection.status === "disconnected" ? <WifiOff className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" /> : <KeyRound className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />}
                <div><p className="text-sm font-medium text-foreground">{connection.message}</p><p className="mt-1 text-xs text-muted-foreground">Webhook: <code>/webhooks/evolution</code> · Eventos: <code>MESSAGES_UPSERT</code></p></div>
              </div>
              <Badge variant={connectionVariant}>{connection.status === "connected" ? "Conectada" : connection.status === "disconnected" ? "Sem conexão" : evolutionStored ? "Pronta para teste" : "Pendente"}</Badge>
            </div>
          </>
        ) : (
          <div className="flex items-start gap-3 rounded-md border bg-muted/40 p-4"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" /><p className="text-sm text-muted-foreground">A Meta continuará sendo usada até você selecionar e salvar a Evolution.</p></div>
        )}

        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        {message ? <Badge variant="success" className="w-fit">{message}</Badge> : null}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={saving}><Save data-icon="inline-start" />{saving ? "Salvando…" : "Salvar canal"}</Button>
          {provider === "evolution" ? <Button type="button" variant="outline" disabled={saving || connection.status === "checking"} onClick={() => void testEvolution()}><Send data-icon="inline-start" />{connection.status === "checking" ? "Testando…" : "Testar Evolution"}</Button> : null}
          <Button type="button" variant="outline" disabled={saving} onClick={() => void loadSettings()}><RefreshCw data-icon="inline-start" />Recarregar</Button>
        </div>
      </FieldGroup>
    </form>
  );
}
