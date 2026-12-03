import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useQueryClient } from "@tanstack/react-query";
import { api, setTokenGetter } from "./client";
import { reconnectQuoteSocket } from "./socket";
import { withWakeRetry } from "./retry";
import { AppAuthContext } from "./auth-context";

const DEMO_KEY = "tradez_demo_session";

function readDemo() {
  try {
    const raw = sessionStorage.getItem(DEMO_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s.expiresAt > Date.now() ? s : null;
  } catch {
    return null;
  }
}

/** Decides which token the API client sends: Clerk when signed in, else the demo token. */
export function AuthBridge({ children }) {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const queryClient = useQueryClient();
  const [demo, setDemo] = useState(readDemo);

  const isDemo = !isSignedIn && !!demo;

  // Registered during render, not in an effect: React runs child effects first, so an effect here
  // would let TanStack Query fire before the token exists (prod bug: every call 401, no header).
  // Idempotent, so re-renders and StrictMode double renders are harmless.
  if (isSignedIn) setTokenGetter((opts) => getToken(opts), { canRefresh: true });
  else if (demo) setTokenGetter(async () => demo.token);
  else setTokenGetter(async () => null);

  // Signing in ends demo mode.
  useEffect(() => {
    if (isSignedIn && demo) {
      sessionStorage.removeItem(DEMO_KEY);
      setDemo(null);
    }
  }, [isSignedIn, demo]);

  // Whenever the identity changes (sign-in, sign-out, user switch, enter/exit demo), drop cached
  // results — including errors such as a 401 — and refetch whatever is on screen with the new token.
  const authKey = !isLoaded
    ? "loading"
    : isSignedIn
      ? `user:${userId}`
      : isDemo
        ? "demo"
        : "anon";
  const prevAuthKey = useRef(authKey);
  useEffect(() => {
    const prev = prevAuthKey.current;
    prevAuthKey.current = authKey;
    // Nothing under /app has fetched while Clerk was loading (ProtectedRoute waits).
    if (prev === authKey || prev === "loading") return;
    queryClient.removeQueries({ type: "inactive" });
    queryClient.resetQueries();
    // The quote socket authenticated with the old token; reconnect with the new one.
    reconnectQuoteSocket();
  }, [authKey, queryClient]);

  /** onRetry(attempt) fires while the server is waking up (first visit after it slept). */
  const startDemo = useCallback(async ({ onRetry } = {}) => {
    // Idempotent POST, so retrying a "no response" error is safe.
    const { token, expiresIn } = await withWakeRetry(
      () => api("/demo/session", { method: "POST", auth: false }),
      { onRetry },
    );
    const session = { token, expiresAt: Date.now() + (expiresIn - 60) * 1000 };
    sessionStorage.setItem(DEMO_KEY, JSON.stringify(session));
    setTokenGetter(async () => token); // usable before the re-render below
    setDemo(session);
  }, []);

  const exitDemo = useCallback(() => {
    sessionStorage.removeItem(DEMO_KEY);
    setDemo(null);
  }, []);

  const value = useMemo(
    () => ({
      isLoaded,
      // The token source above is registered before this provider renders, so "Clerk loaded"
      // is the only remaining condition for /app children to fetch.
      isReady: !!isLoaded,
      isSignedIn: !!isSignedIn,
      isDemo,
      canAccessApp: !!isSignedIn || isDemo,
      startDemo,
      exitDemo,
    }),
    [isLoaded, isSignedIn, isDemo, startDemo, exitDemo],
  );

  return (
    <AppAuthContext.Provider value={value}>{children}</AppAuthContext.Provider>
  );
}
