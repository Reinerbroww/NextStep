"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "@/lib/i18n";
import {
  saveFlow,
  adoptSession,
  clearFlow,
  knownSessionKeys,
  forgetKnownSessionKeys,
} from "@/lib/flow";

type HistoryEntry = {
  id: number;
  sessionKey: string;
  goal: string;
  nextStep: string | null;
  currentStep: number;
  totalSteps: number;
  completedSteps: number;
  isGoalComplete: boolean;
  updatedAt: string;
};

type User = { id: string; email: string; name: string | null };

type AuthError =
  | "invalid_email"
  | "weak_password"
  | "email_taken"
  | "invalid_credentials"
  | "server_error";

const inputClass =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-primary";

export default function HistoryButton() {
  const router = useRouter();
  const { language, t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState(false);
  // undefined = not checked yet, null = guest (not signed in).
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<AuthError | null>(null);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && entries === null) load();
  }

  // History is per account: a guest gets 401 and sees the sign-in form.
  async function load() {
    setError(false);
    try {
      const [historyRes, meRes] = await Promise.all([
        fetch("/api/history"),
        fetch("/api/auth/me"),
      ]);
      const me = await meRes.json().catch(() => ({}));
      if (historyRes.status === 401 || !me?.user) {
        setUser(null);
        return;
      }
      setUser(me.user as User);
      const data = await historyRes.json();
      const list = Array.isArray(data?.entries) ? data.entries : [];
      setEntries(list as HistoryEntry[]);
    } catch {
      setError(true);
    }
  }

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setAuthError(null);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: mode === "signup" ? name : undefined,
          email,
          password,
          // Sessions this browser made as a guest move into the account, so
          // the goal in progress is kept after signing in.
          guestKeys: knownSessionKeys(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.user) {
        setAuthError((data?.error as AuthError) ?? "server_error");
        return;
      }
      forgetKnownSessionKeys();
      setPassword("");
      setEntries(null);
      await load();
    } catch {
      setAuthError("server_error");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Continue clearing locally even if the request failed.
    }
    // Clear this tab's goal so the next person on this device starts fresh.
    clearFlow();
    forgetKnownSessionKeys();
    setUser(null);
    setEntries(null);
    setOpen(false);
    router.push("/");
  }

  async function clearAll() {
    try {
      await fetch("/api/history", { method: "DELETE" });
      setEntries([]);
    } catch {
      setError(true);
    }
  }

  async function openSession(entry: HistoryEntry) {
    try {
      const res = await fetch(
        `/api/session?key=${encodeURIComponent(entry.sessionKey)}`,
      );
      const data = await res.json();
      if (!data?.flow) return;
      adoptSession(entry.sessionKey);
      saveFlow(data.flow);
      setOpen(false);
      router.push(
        entry.isGoalComplete
          ? "/progress"
          : entry.nextStep
            ? "/next"
            : "/plan",
      );
    } catch {
      // Restoring is best-effort; leave the current session untouched.
    }
  }

  function switchMode(next: "login" | "signup") {
    setMode(next);
    setAuthError(null);
  }

  function shortDate(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString(language === "id" ? "id-ID" : "en-US", {
      month: "short",
      day: "numeric",
    });
  }

  function statusLine(e: HistoryEntry): string {
    if (e.isGoalComplete) return t.history.goalComplete;
    if (e.nextStep) {
      return t.history.nextStep.replace(
        "{next}",
        e.nextStep.length > 48 ? e.nextStep.slice(0, 48) + "…" : e.nextStep,
      );
    }
    return t.history.stepsDone
      .replace("{done}", String(e.completedSteps))
      .replace("{total}", String(e.totalSteps));
  }

  function renderBody() {
    if (error) {
      return (
        <div className="px-4 py-8 text-center">
          <p className="text-xs text-secondary">{t.history.error}</p>
        </div>
      );
    }

    if (user === null) {
      return (
        <form onSubmit={submitAuth} className="space-y-3 px-4 py-4">
          <p className="text-xs leading-relaxed text-secondary">
            {t.history.signInPrompt}
          </p>
          <div className="flex gap-1 rounded-md border border-border p-1 text-xs">
            {(["login", "signup"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m)}
                className={`flex-1 rounded px-2 py-1.5 transition-colors ${
                  mode === m
                    ? "bg-primary font-semibold text-white"
                    : "text-secondary hover:text-primary"
                }`}
              >
                {m === "login" ? t.auth.login : t.auth.signup}
              </button>
            ))}
          </div>
          {mode === "signup" && (
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.auth.name}
              aria-label={t.auth.name}
              autoComplete="name"
              maxLength={100}
              className={inputClass}
            />
          )}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t.auth.email}
            aria-label={t.auth.email}
            autoComplete="email"
            className={inputClass}
          />
          <input
            type="password"
            required
            minLength={mode === "signup" ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={
              mode === "signup"
                ? `${t.auth.password} (${t.auth.passwordHint})`
                : t.auth.password
            }
            aria-label={t.auth.password}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            className={inputClass}
          />
          {authError && (
            <p className="text-xs text-danger" role="alert">
              {t.auth.errors[authError] ?? t.auth.errors.server_error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-md bg-primary px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
          >
            {busy
              ? t.auth.working
              : mode === "login"
                ? t.auth.submitLogin
                : t.auth.submitSignup}
          </button>
          <button
            type="button"
            onClick={() => switchMode(mode === "login" ? "signup" : "login")}
            className="w-full text-center text-xs text-secondary underline-offset-4 transition-colors hover:text-primary hover:underline"
          >
            {mode === "login" ? t.auth.switchToSignup : t.auth.switchToLogin}
          </button>
        </form>
      );
    }

    if (entries === null) {
      return (
        <div className="px-4 py-8 text-center">
          <p className="text-xs text-secondary">{t.history.loading}</p>
        </div>
      );
    }

    if (entries.length === 0) {
      return (
        <div className="px-4 py-8 text-center">
          <p className="text-xs text-secondary">{t.history.empty}</p>
        </div>
      );
    }

    return (
      <ul className="max-h-[60dvh] overflow-y-auto sm:max-h-80">
        {entries.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => openSession(e)}
              title={t.history.restoreHint}
              className="w-full border-b border-border px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-surface-light"
            >
              <p className="truncate text-sm font-semibold text-foreground">
                {e.goal}
              </p>
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-xs text-secondary">
                  {statusLine(e)}
                </p>
                <span className="shrink-0 text-xs text-muted">
                  {shortDate(e.updatedAt)}
                </span>
              </div>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={toggle}
        aria-label={t.history.title}
        aria-expanded={open}
        className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border bg-background text-secondary transition-colors hover:border-primary hover:text-primary"
      >
        <svg
          className="h-5 w-5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 8v4l3 3" />
          <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" />
        </svg>
      </button>

      {open && (
        <div className="fixed inset-x-4 top-16 z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-md border border-border bg-background shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-14 sm:w-80 sm:shadow-none">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <p className="text-xs font-semibold uppercase tracking-widest text-muted">
              {user === null ? t.auth.login : t.history.title}
            </p>
            {user && entries?.length ? (
              <button
                type="button"
                onClick={clearAll}
                className="text-xs text-secondary underline-offset-4 transition-colors hover:text-primary hover:underline"
              >
                {t.history.clearAll}
              </button>
            ) : null}
          </div>

          {renderBody()}

          {user && (
            <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
              <p className="min-w-0 truncate text-xs text-muted">
                {t.history.signedInAs.replace("{email}", user.email)}
              </p>
              <button
                type="button"
                onClick={logout}
                className="shrink-0 text-xs text-secondary underline-offset-4 transition-colors hover:text-primary hover:underline"
              >
                {t.history.logout}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
