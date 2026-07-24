export type PortalSession = { accessToken: string; user: { id: string; name: string | null; phone: string; timezone: string } };

const SESSION_KEY = "lia.portal.session.v1";

export function getPortalSession(): PortalSession | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(SESSION_KEY);
    return value ? JSON.parse(value) as PortalSession : null;
  } catch { return null; }
}

export function savePortalSession(session: PortalSession) { window.localStorage.setItem(SESSION_KEY, JSON.stringify(session)); }
export function clearPortalSession() { window.localStorage.removeItem(SESSION_KEY); }
