"use client";

import { useCallback, useEffect, useState } from "react";
import { KeyRound, PlugZap, RefreshCw, Save, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { adminFetch } from "@/lib/admin-api";

type AiSettings = {
  configured: boolean;
  credentialSource: "admin_panel" | "environment" | "none";
  model: string;
  transcriptionModel: string;
};

type AiConnection = {
  status: "checking" | "connected" | "disconnected";
  model?: string;
  checkedAt?: string;
  message: string;
};

const sourceLabels = {
  admin_panel: "Chave salva no painel",
  environment: "Chave definida no ambiente",
  none: "Nenhuma chave configurada",
};

export function AiSettingsForm({ onSaved }: { onSaved: () => void }) {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [transcriptionModel, setTranscriptionModel] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [connection, setConnection] = useState<AiConnection>({ status: "checking", message: "Verificando conexão com a OpenAI…" });

  const testConnection = useCallback(async () => {
    setConnection({ status: "checking", message: "Verificando conexão com a OpenAI…" });
    try {
      const result = await adminFetch<Omit<AiConnection, "status"> & { status: "connected" | "disconnected" }>("ai-settings/test-connection", { method: "POST" });
      setConnection(result);
    } catch (cause) {
      setConnection({
        status: "disconnected",
        message: cause instanceof Error ? cause.message : "Não foi possível testar a conexão com a OpenAI.",
      });
    }
  }, []);

  const loadSettings = useCallback(async () => {
    setError("");
    try {
      const result = await adminFetch<AiSettings>("ai-settings");
      setSettings(result);
      setModel(result.model);
      setTranscriptionModel(result.transcriptionModel);
      await testConnection();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar as configurações da IA.");
      setConnection({ status: "disconnected", message: "Não foi possível consultar a conexão da OpenAI." });
    }
  }, [testConnection]);

  useEffect(() => { void loadSettings(); }, [loadSettings]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const payload: { apiKey?: string; model: string; transcriptionModel: string } = { model, transcriptionModel };
      if (apiKey.trim()) payload.apiKey = apiKey.trim();
      const result = await adminFetch<AiSettings>("ai-settings", { method: "PATCH", body: JSON.stringify(payload) });
      setSettings(result);
      setApiKey("");
      setMessage("Configurações salvas. As próximas mensagens já usarão essa configuração.");
      await testConnection();
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar as configurações da IA.");
    } finally {
      setSaving(false);
    }
  }

  async function resetApiKey() {
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const result = await adminFetch<AiSettings>("ai-settings", { method: "PATCH", body: JSON.stringify({ resetApiKey: true }) });
      setSettings(result);
      setMessage("A chave salva no painel foi removida.");
      await testConnection();
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível remover a chave salva.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="mt-6" onSubmit={submit}>
      <FieldGroup>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-muted/40 p-4">
          <div className="flex items-start gap-3">
            <span className={connection.status === "connected" ? "mt-1.5 size-2.5 shrink-0 rounded-full bg-success" : connection.status === "disconnected" ? "mt-1.5 size-2.5 shrink-0 rounded-full bg-destructive" : "mt-1.5 size-2.5 shrink-0 animate-pulse rounded-full bg-muted-foreground"} aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-foreground">
                {connection.status === "connected" ? "OpenAI conectada" : connection.status === "disconnected" ? "OpenAI sem conexão" : "Verificando conexão"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{connection.message}</p>
            </div>
          </div>
          <Badge variant={connection.status === "connected" ? "success" : connection.status === "disconnected" ? "destructive" : "pending"}>
            <span className={connection.status === "connected" ? "size-1.5 rounded-full bg-success" : connection.status === "disconnected" ? "size-1.5 rounded-full bg-destructive" : "size-1.5 animate-pulse rounded-full bg-muted-foreground"} aria-hidden="true" />
            {connection.status === "connected" ? "Conectada" : connection.status === "disconnected" ? "Desconectada" : "Testando"}
          </Badge>
        </div>
        <Field>
          <FieldLabel htmlFor="openai-api-key">Chave da API OpenAI</FieldLabel>
          <Input id="openai-api-key" type="password" autoComplete="new-password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={settings?.configured ? "Deixe em branco para manter a chave atual" : "sk-…"} />
          <FieldDescription>A chave é enviada apenas para a API da LIA, cifrada no banco e nunca é exibida novamente.</FieldDescription>
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="openai-model">Modelo de conversa</FieldLabel>
            <Input id="openai-model" value={model} onChange={(event) => setModel(event.target.value)} placeholder="gpt-4.1-mini" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="openai-transcription-model">Modelo de áudio</FieldLabel>
            <Input id="openai-transcription-model" value={transcriptionModel} onChange={(event) => setTranscriptionModel(event.target.value)} placeholder="gpt-4o-mini-transcribe" required />
          </Field>
        </div>
        <div className="flex flex-col items-start justify-between gap-3 rounded-md border bg-muted/40 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium text-foreground">{settings ? sourceLabels[settings.credentialSource] : "Verificando configuração…"}</p>
              <p className="mt-1 text-xs text-muted-foreground">O acesso é restrito a administradores principais e todas as alterações entram no histórico de auditoria.</p>
            </div>
          </div>
          {settings?.credentialSource === "admin_panel" ? <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void resetApiKey()}><KeyRound data-icon="inline-start" />Remover chave</Button> : null}
        </div>
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        {message ? <Badge variant="success" className="w-fit">{message}</Badge> : null}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={saving}><Save data-icon="inline-start" />{saving ? "Salvando…" : "Salvar configurações"}</Button>
          <Button type="button" variant="outline" disabled={saving || connection.status === "checking"} onClick={() => void testConnection()}><PlugZap data-icon="inline-start" />{connection.status === "checking" ? "Testando…" : "Testar conexão"}</Button>
          <Button type="button" variant="outline" disabled={saving} onClick={() => void loadSettings()}><RefreshCw data-icon="inline-start" />Recarregar</Button>
        </div>
      </FieldGroup>
    </form>
  );
}
