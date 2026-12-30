const MINUTE = 60_000;

/** How long someone can be inactive before they are signed out. Change it here only. */
export const IDLE_TIMEOUT_MS = 30 * MINUTE;
/** How long before sign-out the warning appears: 2 minutes, or half a shorter timeout. */
export function warningTime(timeoutMs: number) {
  return Math.min(2 * MINUTE, timeoutMs / 2);
}
/** How often activity is saved, at most. */
export const ACTIVITY_SAVE_INTERVAL_MS = 30_000;

const minutes = IDLE_TIMEOUT_MS / MINUTE;
export const IDLE_SIGN_OUT_MESSAGE = `You were signed out after ${minutes} minute${minutes === 1 ? '' : 's'} of inactivity.`;

// Both are shared by every tab. Writing to one fires a "storage" event in the other tabs.
export const LAST_ACTIVITY_KEY = 'sana:last-activity';
export const SIGNED_OUT_KEY = 'sana:signed-out';

/** When someone was last active in any tab, or null if that is not known. */
export function readLastActivity(): number | null {
  return Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || null;
}

export function saveLastActivity(time: number) {
  localStorage.setItem(LAST_ACTIVITY_KEY, String(time));
}

/** Stops the next person to sign in from inheriting an old time. */
export function clearLastActivity() {
  localStorage.removeItem(LAST_ACTIVITY_KEY);
}

export function isIdleExpired(): boolean {
  const lastActivity = readLastActivity();
  return lastActivity !== null && Date.now() - lastActivity >= IDLE_TIMEOUT_MS;
}

export type SignOutReason = 'manual' | 'idle';

/** Tells the other tabs. The time makes each value new, as unchanged values fire no event. */
export function announceSignOut(reason: SignOutReason) {
  localStorage.setItem(SIGNED_OUT_KEY, `${reason}:${Date.now()}`);
}
