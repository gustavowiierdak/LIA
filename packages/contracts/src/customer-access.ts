/** Política comum ao webhook, resumo diário e worker de lembretes. */
export function customerAccessAllowed(user: {
  isActive: boolean;
  onboardingCompletedAt: Date | null;
  customerAccount: { status: string; trialEndsAt: Date | null; paymentRequired?: boolean; accessUntil?: Date | null } | null;
}, now = new Date()): boolean {
  if (!user.isActive) return false;
  const account = user.customerAccount;
  if (!account) return Boolean(user.onboardingCompletedAt);
  if (account.paymentRequired) return account.status === "ACTIVE" && Boolean(account.accessUntil && account.accessUntil > now);
  return account.status === "ACTIVE" || (account.status === "TRIAL" && Boolean(account.trialEndsAt && account.trialEndsAt > now));
}
