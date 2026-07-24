import { clearAdminSession, getAdminSession } from "@/lib/admin-session";

export async function adminFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = getAdminSession();
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (session?.accessToken) headers.set("Authorization", `Bearer ${session.accessToken}`);

  const response = await fetch(`/api/admin/${path.replace(/^\//, "")}`, { ...init, headers, cache: "no-store" });
  if (response.status === 401) {
    clearAdminSession();
    window.location.assign("/login");
    throw new Error("Sessão expirada.");
  }
  if (!response.ok) {
    let message = "Não foi possível carregar os dados.";
    try {
      const body = await response.json() as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // Keep a stable UI message when the upstream response is not JSON.
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}
