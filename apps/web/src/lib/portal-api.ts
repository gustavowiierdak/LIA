import { clearPortalSession } from "./portal-session";

export async function portalFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(`/api/portal/${path.replace(/^\//, "")}`, { ...init, headers, credentials: "same-origin", signal: init?.signal ?? AbortSignal.timeout(20_000) });
  if (response.status === 401 && !path.startsWith("auth/")) {
    clearPortalSession();
    window.location.href = "/app/login";
    throw new Error("Sessão pessoal expirada.");
  }
  if (!response.ok) {
    if (response.status === 403 && path === "dashboard") window.location.href = "/app/subscription";
    const body = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(body?.message ?? "Não foi possível carregar seus dados.");
  }
  return response.json() as Promise<T>;
}
