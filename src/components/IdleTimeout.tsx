import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  ACTIVITY_SAVE_INTERVAL_MS,
  IDLE_TIMEOUT_MS,
  LAST_ACTIVITY_KEY,
  readLastActivity,
  saveLastActivity,
  warningTime,
} from '../lib/idleTimeout';

const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'wheel', 'scroll'];

/** Signs out an inactive user, after a warning. Renders nothing until the warning is due. */
export default function IdleTimeout() {
  const { user, signOutIdle } = useAuth();
  const userId = user?.id;
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  // This tab's own activity, which can be newer than the saved time.
  const lastActivity = useRef(0);

  // Always compares clock times, because timers stop while a computer sleeps.
  const check = useCallback(() => {
    const saved = readLastActivity();
    const latest = Math.max(lastActivity.current, saved ?? 0);
    const remaining = latest + IDLE_TIMEOUT_MS - Date.now();

    if (remaining <= 0) {
      setSecondsLeft(null);
      void signOutIdle();
      return;
    }
    // Runs every second, so activity soon after a save is still saved once the interval is up.
    if (saved === null || (latest > saved && Date.now() - saved >= ACTIVITY_SAVE_INTERVAL_MS)) {
      saveLastActivity(latest);
    }
    setSecondsLeft(remaining <= warningTime(IDLE_TIMEOUT_MS) ? Math.ceil(remaining / 1000) : null);
  }, [signOutIdle]);

  useEffect(() => {
    if (!userId) return;
    lastActivity.current = readLastActivity() ?? Date.now();

    function handleActivity() {
      const latest = Math.max(lastActivity.current, readLastActivity() ?? 0);
      // Once the warning is due, only its button counts, so a bumped desk can't dismiss it.
      if (Date.now() - latest < IDLE_TIMEOUT_MS - warningTime(IDLE_TIMEOUT_MS)) {
        lastActivity.current = Date.now();
      }
      check();
    }
    function handleStorage(event: StorageEvent) {
      if (event.key === LAST_ACTIVITY_KEY) check();
    }

    check();
    const interval = setInterval(check, 1000);
    const options = { capture: true, passive: true };
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, handleActivity, options));
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(interval);
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, handleActivity, options));
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', check);
      setSecondsLeft(null);
    };
  }, [userId, check]);

  // Starts a full timeout again, in every tab. Too late if the time already ran out, e.g. during sleep.
  function staySignedIn() {
    const latest = Math.max(lastActivity.current, readLastActivity() ?? 0);
    if (Date.now() - latest < IDLE_TIMEOUT_MS) {
      lastActivity.current = Date.now();
      saveLastActivity(lastActivity.current);
    }
    check();
  }

  if (!userId || secondsLeft === null) return null;
  return <IdleWarning secondsLeft={secondsLeft} onStay={staySignedIn} />;
}

function IdleWarning({ secondsLeft, onStay }: { secondsLeft: number; onStay: () => void }) {
  const button = useRef<HTMLButtonElement>(null);

  // Moves focus to the button, then back to the field the user was in.
  useEffect(() => {
    const previous = document.activeElement;
    button.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  const time = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-title"
        aria-describedby="idle-description"
        // The button is the only control, so Tab must not reach the page behind.
        onKeyDown={(e) => e.key === 'Tab' && e.preventDefault()}
        className="bg-white rounded-2xl shadow-2xl p-6 w-full max-w-sm text-center"
      >
        <h2 id="idle-title" className="text-lg font-semibold text-slate-900">
          Still there?
        </h2>
        <p id="idle-description" className="text-sm text-slate-600 mt-2">
          You&apos;ll be signed out in {time}
        </p>
        <button
          ref={button}
          type="button"
          onClick={onStay}
          className="w-full bg-blue-600 hover:bg-blue-500 text-white font-semibold py-3 rounded-xl transition text-sm mt-5 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          Stay signed in
        </button>
      </div>
    </div>
  );
}
