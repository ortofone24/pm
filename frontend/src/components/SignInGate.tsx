"use client";

import {
  useCallback,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { BoardsWorkspace } from "@/components/BoardsWorkspace";
import { ApiError, login, logout, register } from "@/lib/api";

const sessionKey = "pm-kanban-token";
const sessionChangeEvent = "pm-kanban-session-change";

const subscribeToSession = (onChange: () => void) => {
  window.addEventListener(sessionChangeEvent, onChange);
  return () => window.removeEventListener(sessionChangeEvent, onChange);
};

const getSessionSnapshot = () => sessionStorage.getItem(sessionKey);
const getServerSnapshot = () => null;

const updateSession = (token: string | null) => {
  if (token) {
    sessionStorage.setItem(sessionKey, token);
  } else {
    sessionStorage.removeItem(sessionKey);
  }
  window.dispatchEvent(new Event(sessionChangeEvent));
};

export const SignInGate = () => {
  const token = useSyncExternalStore(
    subscribeToSession,
    getSessionSnapshot,
    getServerSnapshot
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [registering, setRegistering] = useState(false);

  const handleSessionExpired = useCallback(() => {
    updateSession(null);
    setError("Your session expired. Please sign in again.");
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      const newToken = await (registering ? register(username, password) : login(username, password));
      updateSession(newToken);
      setPassword("");
      setError("");
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 401
          ? "Incorrect username or password."
          : error instanceof Error
            ? error.message
            : "Unable to sign in."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (!token) return;
    setBusy(true);
    try {
      await logout(token);
      updateSession(null);
      for (const key of Object.keys(sessionStorage)) {
        if (key === "pm-ai-chat-v1" || key.startsWith("pm-ai-chat-v1-")) {
          sessionStorage.removeItem(key);
        }
      }
      setUsername("");
      setPassword("");
      setError("");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        handleSessionExpired();
      } else {
        setError(error instanceof Error ? error.message : "Unable to sign out.");
      }
    } finally {
      setBusy(false);
    }
  };

  if (token) {
    return (
      <>
        {error && (
          <p role="alert" className="p-4 text-red-700">
            {error}
          </p>
        )}
        <BoardsWorkspace
          token={token}
          onTokenChanged={updateSession}
          onSessionExpired={handleSessionExpired}
          onSignOut={() => void handleSignOut()}
          signingOut={busy}
        />
      </>
    );
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-6 py-12">
      <div className="pointer-events-none absolute left-0 top-0 h-[420px] w-[420px] -translate-x-1/3 -translate-y-1/3 rounded-full bg-[radial-gradient(circle,_rgba(32,157,215,0.25)_0%,_rgba(32,157,215,0.05)_55%,_transparent_70%)]" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-[520px] w-[520px] translate-x-1/4 translate-y-1/4 rounded-full bg-[radial-gradient(circle,_rgba(117,57,145,0.18)_0%,_rgba(117,57,145,0.05)_55%,_transparent_75%)]" />

      <section className="relative w-full max-w-md rounded-[32px] border border-[var(--stroke)] bg-white/90 p-8 shadow-[var(--shadow)] backdrop-blur">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[var(--gray-text)]">
          Kanban Studio
        </p>
        <h1 className="mt-4 font-display text-3xl font-semibold text-[var(--navy-dark)]">
          {registering ? "Create your account" : "Sign in to your board"}
        </h1>
        <p className="mt-3 text-sm leading-6 text-[var(--gray-text)]">
          Enter your credentials to open your project workspace.
        </p>

        <form onSubmit={handleSubmit} className="mt-8 space-y-5">
          <div>
            <label
              htmlFor="username"
              className="mb-2 block text-sm font-semibold text-[var(--navy-dark)]"
            >
              Username
            </label>
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              maxLength={50}
              pattern={registering ? "[A-Za-z0-9_.\\-]+" : undefined}
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="w-full rounded-xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm text-[var(--navy-dark)] outline-none transition focus:border-[var(--primary-blue)]"
            />
            {registering && (
              <p className="mt-1 text-xs text-[var(--gray-text)]">
                Use letters, numbers, underscores, hyphens, or periods.
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm font-semibold text-[var(--navy-dark)]"
            >
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete={registering ? "new-password" : "current-password"}
              minLength={registering ? 8 : undefined}
              maxLength={256}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-xl border border-[var(--stroke)] bg-white px-4 py-3 text-sm text-[var(--navy-dark)] outline-none transition focus:border-[var(--primary-blue)]"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm font-medium text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-full bg-[var(--secondary-purple)] px-5 py-3 text-sm font-semibold uppercase tracking-wide text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {registering ? "Create account" : "Sign in"}
          </button>
        </form>

        <button type="button" className="mt-6 w-full text-center text-sm text-[var(--primary-blue)]"
          onClick={() => { setRegistering(!registering); setError(""); setPassword(""); }}>
          {registering ? "Already have an account? Sign in" : "Create an account"}
        </button>
      </section>
    </main>
  );
};
