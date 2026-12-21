import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import IdleTimeout from '../components/IdleTimeout';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import {
  IDLE_SIGN_OUT_MESSAGE,
  IDLE_TIMEOUT_MS,
  LAST_ACTIVITY_KEY,
  SIGNED_OUT_KEY,
} from '../lib/idleTimeout';

type Session = { user: { id: string } } | null;
type Listener = (event: string, session: Session) => void;

// Lets a test try another timeout. Only the timer reads these; the app-load check keeps the real one.
const timeout = vi.hoisted(() => ({ ms: 0 }));
vi.mock('../lib/idleTimeout', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/idleTimeout')>();
  timeout.ms = real.IDLE_TIMEOUT_MS;
  return {
    ...real,
    get IDLE_TIMEOUT_MS() {
      return timeout.ms;
    },
  };
});

// A small stand-in for Supabase that keeps a session and notifies listeners, like the real one.
const fake = vi.hoisted(() => ({
  session: null as Session,
  listeners: new Set<Listener>(),
  mustChangePassword: false,
  signOut: vi.fn(),
  from: vi.fn(),
}));

vi.mock('../components/Layout', () => ({ default: () => <input aria-label="App content" /> }));
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: fake.session } }),
      onAuthStateChange: (listener: Listener) => {
        fake.listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => fake.listeners.delete(listener) } } };
      },
      signInWithPassword: async () => {
        fake.session = { user: { id: 'u2' } };
        fake.listeners.forEach((listener) => listener('SIGNED_IN', fake.session));
        return { error: null };
      },
      signOut: fake.signOut,
    },
    from: fake.from,
  },
}));

// Newer Node versions define an empty localStorage that hides jsdom's, so bring our own.
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

const MINUTE = 60_000;
const START = new Date('2026-12-21T08:00:00Z').getTime();

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const savedActivity = () => Number(localStorage.getItem(LAST_ACTIVITY_KEY));
const warning = () => screen.queryByRole('alertdialog');

/** Does what the browser does in this tab when another tab writes to localStorage. */
function fromOtherTab(key: string, newValue: string) {
  localStorage.setItem(key, newValue);
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key, newValue })));
}

async function openApp() {
  const view = render(<App />);
  await wait(0);
  return view;
}

function expectSignedIn() {
  expect(screen.getByLabelText('App content')).toBeInTheDocument();
  expect(fake.signOut).not.toHaveBeenCalled();
}

function expectLoginPage() {
  expect(window.location.pathname).toBe('/login');
  expect(screen.queryByLabelText('App content')).not.toBeInTheDocument();
  expect(warning()).not.toBeInTheDocument();
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.clearAllMocks();
  stored.clear();
  window.history.replaceState(null, '', '/');
  fake.session = { user: { id: 'u1' } };
  fake.listeners.clear();
  fake.mustChangePassword = false;
  timeout.ms = 30 * MINUTE;
  fake.signOut.mockImplementation(async () => {
    fake.session = null;
    fake.listeners.forEach((listener) => listener('SIGNED_OUT', null));
    return { error: null };
  });
  fake.from.mockImplementation(() => ({
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({
          data: {
            id: 'u1',
            name: 'Jane',
            role: 'teacher',
            approval_status: 'approved',
            school_id: null,
            must_change_password: fake.mustChangePassword,
          },
          error: null,
        }),
      }),
    }),
  }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('being idle', () => {
  it('uses a 30-minute timeout', () => {
    expect(IDLE_TIMEOUT_MS).toBe(30 * MINUTE);
  });

  it('signs out after 30 minutes and says why', async () => {
    await openApp();
    await wait(30 * MINUTE - 1000);
    expectSignedIn();

    await wait(1000);
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expectLoginPage();
    expect(
      screen.getByText('You were signed out after 30 minutes of inactivity.')
    ).toBeInTheDocument();
  });

  it('hides the data at once, even if the sign-out request hangs', async () => {
    fake.signOut.mockReturnValue(new Promise(() => {}));
    await openApp();
    await wait(IDLE_TIMEOUT_MS);
    expectLoginPage();
  });

  it('warns at 28 minutes and counts down', async () => {
    await openApp();
    await wait(28 * MINUTE - 1000);
    expect(warning()).not.toBeInTheDocument();

    await wait(1000);
    expect(warning()).toHaveTextContent("Still there?You'll be signed out in 2:00");
    expect(screen.getByRole('button', { name: 'Stay signed in' })).toHaveFocus();

    await wait(55_000);
    expect(warning()).toHaveTextContent('1:05');
  });

  it('gives the same warning on the forced "Set your password" step', async () => {
    fake.mustChangePassword = true;
    await openApp();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'half-typed' } });

    await wait(28 * MINUTE);
    expect(warning()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(warning()).not.toBeInTheDocument();
    expect(screen.getByLabelText('New password')).toHaveValue('half-typed');

    await wait(30 * MINUTE);
    expectLoginPage();
  });

  it('does nothing on the login page', async () => {
    fake.session = null;
    await openApp();
    await wait(2 * IDLE_TIMEOUT_MS);
    expect(fake.signOut).not.toHaveBeenCalled();
    expect(screen.queryByText(IDLE_SIGN_OUT_MESSAGE)).not.toBeInTheDocument();
  });
});

describe('a 1-minute timeout', () => {
  beforeEach(() => {
    timeout.ms = MINUTE;
  });

  it('warns at 30 seconds, not at sign-in', async () => {
    await openApp();
    expect(warning()).not.toBeInTheDocument();
    await wait(29_000);
    expect(warning()).not.toBeInTheDocument();

    await wait(1000);
    expect(warning()).toHaveTextContent('0:30');
    await wait(30_000);
    expectLoginPage();
  });

  it('lets "Stay signed in" close the warning for another 30 seconds', async () => {
    await openApp();
    await wait(40_000);
    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(warning()).not.toBeInTheDocument();

    await wait(29_000);
    expect(warning()).not.toBeInTheDocument();
    await wait(1000);
    expect(warning()).toHaveTextContent('0:30');
    expectSignedIn();
  });
});

describe('activity', () => {
  it.each([
    ['mouse', () => fireEvent.mouseMove(document.body)],
    ['keyboard', () => fireEvent.keyDown(document.body, { key: 'a' })],
    ['touch', () => fireEvent.touchStart(document.body)],
    ['scroll', () => fireEvent.scroll(document.body)],
  ])('resets the timer (%s)', async (_name, act) => {
    await openApp();
    await wait(27 * MINUTE);
    act();
    await wait(27 * MINUTE);
    expect(warning()).not.toBeInTheDocument();
    expectSignedIn();

    await wait(3 * MINUTE);
    expectLoginPage();
  });

  it('is saved at most every 30 seconds, without losing the latest', async () => {
    await openApp();
    await wait(10_000);
    fireEvent.mouseMove(document.body);
    expect(savedActivity()).toBe(START);

    await wait(20_000);
    expect(savedActivity()).toBe(START + 10_000);
  });

  it('does not dismiss the warning, but "Stay signed in" does and resets the timer', async () => {
    await openApp();
    await wait(29 * MINUTE);
    fireEvent.mouseMove(document.body);
    expect(warning()).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stay signed in' }));
    expect(warning()).not.toBeInTheDocument();
    expect(savedActivity()).toBe(START + 29 * MINUTE);

    await wait(27 * MINUTE);
    expectSignedIn();
  });

  it('cannot revive a session that ran out while the computer slept', async () => {
    await openApp();
    vi.setSystemTime(START + 45 * MINUTE); // The clock moves on, but no timers ran.
    fireEvent.mouseMove(document.body);
    await wait(0);
    expectLoginPage();
  });
});

describe('opening the app', () => {
  it('signs out before loading any data if the last activity was too long ago', async () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(START - 31 * MINUTE));
    await openApp();
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expect(fake.from).not.toHaveBeenCalled();
    expectLoginPage();
    expect(screen.getByText(IDLE_SIGN_OUT_MESSAGE)).toBeInTheDocument();
  });

  it('continues the timer from the last activity', async () => {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(START - 20 * MINUTE));
    await openApp();
    expectSignedIn();
    await wait(8 * MINUTE);
    expect(warning()).toBeInTheDocument();
  });

  it("does not hold the previous user's idle time against the next person", async () => {
    const { unmount } = await openApp();
    await wait(3 * IDLE_TIMEOUT_MS);
    expectLoginPage();
    unmount();
    fake.signOut.mockClear();

    fake.session = { user: { id: 'u2' } };
    await openApp();
    await wait(5000);
    expectSignedIn();
  });
});

describe('signing in', () => {
  /** Only the parts that sign in, so the login page's redirects stay out of the way. */
  function SignInButton() {
    const { user, signIn } = useAuth();
    return user ? (
      <input aria-label="App content" />
    ) : (
      <button onClick={() => signIn('next@school.ke', 'secret-pass')}>Sign in</button>
    );
  }

  it('resets an old last-activity time instead of signing straight back out', async () => {
    fake.session = null;
    render(
      <AuthProvider>
        <SignInButton />
        <IdleTimeout />
      </AuthProvider>
    );
    await wait(0);
    // Left behind, e.g. by another tab, after this one loaded.
    localStorage.setItem(LAST_ACTIVITY_KEY, String(START - 2 * IDLE_TIMEOUT_MS));

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await wait(5000);
    expectSignedIn();
    expect(savedActivity()).toBe(START);
  });
});

describe('other tabs', () => {
  it('reset the timer here when they are active, and close the warning', async () => {
    await openApp();
    await wait(29 * MINUTE);
    expect(warning()).toBeInTheDocument();

    fromOtherTab(LAST_ACTIVITY_KEY, String(Date.now()));
    expect(warning()).not.toBeInTheDocument();
    await wait(27 * MINUTE);
    expectSignedIn();
  });

  it.each([
    ['by hand', 'manual', false],
    ['for inactivity', 'idle', true],
  ])('sign this one out when they sign out %s', async (_name, reason, showsMessage) => {
    await openApp();
    fromOtherTab(SIGNED_OUT_KEY, `${reason}:${START}`);
    expectLoginPage();
    expect(screen.queryAllByText(IDLE_SIGN_OUT_MESSAGE)).toHaveLength(showsMessage ? 1 : 0);
    // The other tab ended the session. Ending it again could sign out whoever signs in next.
    expect(fake.signOut).not.toHaveBeenCalled();
  });

  it('are told when this one signs out', async () => {
    await openApp();
    await wait(IDLE_TIMEOUT_MS);
    expect(localStorage.getItem(SIGNED_OUT_KEY)).toMatch(/^idle:/);
  });
});
