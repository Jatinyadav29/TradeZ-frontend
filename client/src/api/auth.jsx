import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useQueryClient } from "@tanstack/react-query";
import { api, setTokenGetter } from "./client";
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
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const queryClient = useQueryClient();
  const [demo, setDemo] = useState(readDemo);

  const isDemo = !isSignedIn && !!demo;

  useEffect(() => {
    if (isSignedIn) setTokenGetter(() => getToken());
    else if (demo) setTokenGetter(async () => demo.token);
    else setTokenGetter(async () => null);
  }, [isSignedIn, getToken, demo]);

  // Signing in ends demo mode.
  useEffect(() => {
    if (isSignedIn && demo) {
      sessionStorage.removeItem(DEMO_KEY);
      setDemo(null);
      queryClient.clear();
    }
  }, [isSignedIn, demo, queryClient]);

  /** onRetry(attempt) fires while the server is waking up (first visit after it slept). */
  const startDemo = useCallback(async ({ onRetry } = {}) => {
    // Idempotent POST, so retrying a "no response" error is safe.
    const { token, expiresIn } = await withWakeRetry(
      () => api("/demo/session", { method: "POST", auth: false }),
      { onRetry },
    );
    const session = { token, expiresAt: Date.now() + (expiresIn - 60) * 1000 };
    sessionStorage.setItem(DEMO_KEY, JSON.stringify(session));
    setTokenGetter(async () => token);
    queryClient.clear();
    setDemo(session);
  }, [queryClient]);

  const exitDemo = useCallback(() => {
    sessionStorage.removeItem(DEMO_KEY);
    setDemo(null);
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo(
    () => ({
      isLoaded,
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
