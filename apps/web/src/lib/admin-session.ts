const SESSION_KEY = "lia.admin.session.v1";
const LEGACY_SESSION_KEY = "ponto.admin.session.v1";

export type AdminSession = { accessToken: string; name: string; role: string };

export function getAdminSession(): AdminSession | null {
  const stored = window.sessionStorage.getItem(SESSION_KEY) ?? window.sessionStorage.getItem(LEGACY_SESSION_KEY);
  if (!stored) return null;
  try {
    const session = JSON.parse(stored) as AdminSession;
    window.sessionStorage.setItem(SESSION_KEY, stored);
    window.sessionStorage.removeItem(LEGACY_SESSION_KEY);
    return session;
  } catch {
    window.sessionStorage.removeItem(SESSION_KEY);
    window.sessionStorage.removeItem(LEGACY_SESSION_KEY);
    return null;
  }
}

export function saveAdminSession(session: AdminSession) { window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); }
export function clearAdminSession() { window.sessionStorage.removeItem(SESSION_KEY); window.sessionStorage.removeItem(LEGACY_SESSION_KEY); }
