"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, KeyRound, PlugZap, RefreshCw, Save, Send, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { adminFetch } from "@/lib/admin-api";

type TelegramSettings = {
  telegram: {
    configured: boolean;
    webhookUrl: string;
    hasBotToken: boolean;
    hasWebhookSecret: boolean;
  };
};

type TelegramConnection = {
  status: "idle" | "checking" | "connected" | "disconnected";
  message: string;
  bot?: { id: string; name: string; username: string | null };
  webhook?: { active: boolean; url: string; pendingUpdates: number; lastError: string | null };
};

export function TelegramSettingsForm({ onSaved }: { onSaved: () => void }) {
  const [settings, setSettings] = useState<TelegramSettings | null>(null);
  const [botToken, setBotToken] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [connection, setConnection] = useState<TelegramConnection>({ status: "idle", message: "Salve a configuração e teste o bot." });

  const loadSettings = useCallback(async () => {
    setError("");
    try {
      const result = await adminFetch<TelegramSettings>("whatsapp-settings");
      setSettings(result);
      setWebhookUrl(result.telegram.webhookUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a configuração do Telegram.");
    }
  }, []);

  useEffect(() => { void loadSettings(); }, [loadSettings]);

  function generateSecret() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    setWebhookSecret(Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join(""));
  }

  async function testConnection() {
    setError("");
    setConnection({ status: "checking", message: "Testando o bot no Telegram…" });
    try {
      const result = await adminFetch<Omit<TelegramConnection, "status"> & { status: "connected" | "disconnected" }>("whatsapp-settings/test-telegram", { method: "POST" });
      setConnection(result);
    } catch (cause) {
      setConnection({ status: "disconnected", message: cause instanceof Error ? cause.message : "Não foi possível testar o Telegram." });
    }
  }

  async function registerWebhook() {
    setError("");
    setConnection({ status: "checking", message: "Ativando o webhook no Telegram…" });
    try {
      const result = await adminFetch<Omit<TelegramConnection, "status"> & { status: "connected" | "disconnected" }>("whatsapp-settings/register-telegram-webhook", { method: "POST" });
      setConnection(result);
      setMessage("Webhook do Telegram ativado. As próximas mensagens já chegarão à LIA.");
      onSaved();
    } catch (cause) {
      setConnection({ status: "disconnected", message: cause instanceof Error ? cause.message : "Não foi possível ativar o webhook." });
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const payload: Record<string, string> = { telegramWebhookUrl: webhookUrl.trim() };
      if (botToken.trim()) payload.telegramBotToken = botToken.trim();
      if (webhookSecret.trim()) payload.telegramWebhookSecret = webhookSecret.trim();
      const result = await adminFetch<TelegramSettings>("whatsapp-settings", { method: "PATCH", body: JSON.stringify(payload) });
      setSettings(result);
      setBotToken("");
      setWebhookSecret("");
      setMessage("Configuração do Telegram salva com segurança. Agora teste e ative o webhook.");
      setConnection({ status: "idle", message: "Configuração salva. Teste o bot antes de ativar o webhook." });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar a configuração do Telegram.");
    } finally {
      setSaving(false);
    }
  }

  const credentialsStored = Boolean(settings?.telegram.hasBotToken && settings?.telegram.hasWebhookSecret);
  const connectionVariant = connection.status === "connected" ? "success" : connection.status === "disconnected" ? "destructive" : "pending";

  return (
    <form className="mt-6" onSubmit={submit}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="telegram-bot-token">Token do bot</FieldLabel>
          <Input id="telegram-bot-token" type="password" autoComplete="new-password" value={botToken} onChange={(event) => setBotToken(event.target.value)} placeholder={settings?.telegram.hasBotToken ? "Deixe em branco para manter o token atual" : "Token fornecido pelo @BotFather"} required={!settings?.telegram.hasBotToken} />
          <FieldDescription>Crie o bot com o <code>@BotFather</code>. O token é cifrado e nunca volta a ser exibido.</FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="telegram-webhook-url">URL pública do webhook</FieldLabel>
          <Input id="telegram-webhook-url" type="url" value={webhookUrl} onChange={(event) => setWebhookUrl(event.target.value)} placeholder="https://seu-dominio.com/webhooks/telegram" required />
          <FieldDescription>Use uma URL HTTPS pública terminando em <code>/webhooks/telegram</code>. O endereço do ngrok também funciona.</FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="telegram-webhook-secret">Segredo do webhook</FieldLabel>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Input id="telegram-webhook-secret" type="password" autoComplete="new-password" value={webhookSecret} onChange={(event) => setWebhookSecret(event.target.value.replace(/[^A-Za-z0-9_-]/g, ""))} placeholder={settings?.telegram.hasWebhookSecret ? "Deixe em branco para manter o segredo atual" : "Gere um segredo forte"} required={!settings?.telegram.hasWebhookSecret} />
            <Button type="button" variant="outline" onClick={generateSecret}><KeyRound data-icon="inline-start" />Gerar segredo</Button>
          </div>
          <FieldDescription>O Telegram enviará esse valor no cabeçalho de segurança de todas as atualizações.</FieldDescription>
        </Field>

        <Field orientation="horizontal">
          <div className="flex items-start gap-3">
            {connection.status === "connected" ? <PlugZap className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> : connection.status === "disconnected" ? <ShieldCheck className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" /> : <Bot className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />}
            <div>
              <FieldLabel>Estado da integração</FieldLabel>
              <FieldDescription>{connection.message}</FieldDescription>
              {connection.webhook?.lastError ? <p className="mt-1 text-xs text-destructive">Último erro do Telegram: {connection.webhook.lastError}</p> : null}
            </div>
          </div>
          <Badge variant={connectionVariant}>{connection.status === "connected" ? connection.webhook?.active ? "Ativo" : "Bot conectado" : connection.status === "disconnected" ? "Sem conexão" : credentialsStored ? "Pronto para teste" : "Pendente"}</Badge>
        </Field>

        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        {message ? <Badge variant="success" className="w-fit">{message}</Badge> : null}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={saving}><Save data-icon="inline-start" />{saving ? "Salvando…" : "Salvar Telegram"}</Button>
          <Button type="button" variant="outline" disabled={saving || connection.status === "checking"} onClick={() => void testConnection()}><PlugZap data-icon="inline-start" />{connection.status === "checking" ? "Verificando…" : "Testar bot"}</Button>
          <Button type="button" variant="outline" disabled={saving || connection.status === "checking" || !credentialsStored} onClick={() => void registerWebhook()}><Send data-icon="inline-start" />Ativar webhook</Button>
          <Button type="button" variant="outline" disabled={saving} onClick={() => void loadSettings()}><RefreshCw data-icon="inline-start" />Recarregar</Button>
        </div>
      </FieldGroup>
    </form>
  );
}
