import { createContext, useContext } from "react";

export const AppAuthContext = createContext(null);

export function useAppAuth() {
  const ctx = useContext(AppAuthContext);
  if (!ctx) throw new Error("useAppAuth must be used inside <AuthBridge>");
  return ctx;
}
