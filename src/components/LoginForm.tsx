"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/useAppRouter";
import ThemeToggle from "@/components/ThemeToggle";
import { HudFrameForm } from "@/components/hud/HudFrame";
import BusyLabel from "@/components/hud/BusyLabel";

export default function LoginForm() {
  const router = useAppRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // A locked account (0.5.39): a Super Admin can unlock it with a code
  // emailed to them (lib/loginUnlock.ts). The pass from a right code goes
  // with the next sign-ins and lifts the account lock only.
  const [locked, setLocked] = useState(false);
  const [codeSent, setCodeSent] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [unlockPass, setUnlockPass] = useState<string | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);

  async function requestCode() {
    setError(null);
    setUnlockBusy(true);
    try {
      const res = await fetch("/api/auth/unlock/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Couldn't send a code");
      else setCodeSent(data.message ?? "If this account can be unlocked by email, a code is on its way.");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setUnlockBusy(false);
    }
  }

  async function verifyCode() {
    setError(null);
    setUnlockBusy(true);
    try {
      const res = await fetch("/api/auth/unlock/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "That code didn't work");
        return;
      }
      setUnlockPass(data.unlockPass);
      setLocked(false);
      setCodeSent(null);
      setCode("");
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setUnlockBusy(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, ...(unlockPass ? { unlockPass } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Login failed");
        setLocked(data.code === "ACCOUNT_LOCKED");
        return;
      }
      router.push(data.mustChangePassword ? "/change-password" : "/");
      router.refresh();
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-4 relative">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <HudFrameForm
        onSubmit={handleSubmit}
        corners="all"
        className="hud-enter w-full max-w-sm bg-white dark:bg-neutral-900 rounded-2xl shadow-sm border border-black/5 dark:border-white/10 p-8 space-y-4"
      >
        <div className="flex flex-col items-center text-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-square-navy.png" alt="SG-ERP" className="h-16 w-16 dark:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-square-white.png" alt="SG-ERP" className="h-16 w-16 hidden dark:block" />
          <div>
            <h1 className="font-heading font-semibold text-xl uppercase tracking-wide">SG-ERP</h1>
            <p className="text-sm text-black/50 dark:text-white/50">Sign in to continue</p>
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Username</label>
          <input
            className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus
            required
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm font-medium">Password</label>
          <input
            type="password"
            className="w-full rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        {unlockPass && !locked && (
          <p className="text-sm text-green-700 dark:text-green-400">Unlocked. Sign in with your password.</p>
        )}

        {locked && (
          <div className="rounded-lg border border-black/10 dark:border-white/10 p-3 space-y-2 text-sm">
            <p className="text-black/60 dark:text-white/60">
              Super Admin? We can email you a one-time code to unlock this account now.
            </p>
            {!codeSent ? (
              <button
                type="button"
                onClick={requestCode}
                disabled={unlockBusy || !username.trim()}
                className="text-accent font-medium hover:underline disabled:opacity-50"
              >
                <BusyLabel busy={unlockBusy} label="Sending...">Email me an unlock code</BusyLabel>
              </button>
            ) : (
              <div className="space-y-2">
                <p className="text-black/60 dark:text-white/60">{codeSent}</p>
                <div className="flex gap-2">
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="6-digit code"
                    maxLength={8}
                    className="flex-1 rounded-lg border border-black/10 dark:border-white/10 bg-transparent px-3 py-2 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-accent"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={verifyCode}
                    disabled={unlockBusy || code.replace(/\s+/g, "").length !== 6}
                    className="rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-sm font-medium disabled:opacity-50"
                  >
                    <BusyLabel busy={unlockBusy} label="Checking...">Unlock</BusyLabel>
                  </button>
                </div>
                <button type="button" onClick={requestCode} disabled={unlockBusy} className="text-xs text-black/50 dark:text-white/50 hover:underline">
                  Send a new code
                </button>
              </div>
            )}
          </div>
        )}

        <span className="btn-glow block w-full">
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-accent text-ink btn-skew py-2 text-sm font-semibold uppercase tracking-wide disabled:opacity-50"
          >
            <BusyLabel busy={loading} label="Signing in...">Sign in</BusyLabel>
          </button>
        </span>
      </HudFrameForm>
    </main>
  );
}
