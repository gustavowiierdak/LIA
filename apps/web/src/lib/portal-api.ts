import { clearPortalSession, getPortalSession } from "./portal-session";

export async function portalFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const session = getPortalSession();
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  if (session?.accessToken) headers.set("Authorization", `Bearer ${session.accessToken}`);
  const response = await fetch(`/api/portal/${path.replace(/^\//, "")}`, { ...init, headers });
  if (response.status === 401) {
    clearPortalSession();
    window.location.href = "/app/login";
    throw new Error("Sessão pessoal expirada.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(body?.message ?? "Não foi possível carregar seus dados.");
  }
  return response.json() as Promise<T>;
}
