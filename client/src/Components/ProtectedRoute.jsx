import React from "react";
import { RedirectToSignIn } from "@clerk/clerk-react";
import { useAppAuth } from "../api/auth-context";

/**
 * Signed-in users and demo visitors can enter /app. Children render only once auth is ready
 * (Clerk loaded and the API token source registered), so no query can fire without a token.
 */
const ProtectedRoute = ({ children }) => {
  const { isReady, canAccessApp } = useAppAuth();
  if (!isReady) return <div className="min-h-screen bg-[#050505]" />;
  return canAccessApp ? children : <RedirectToSignIn />;
};

export default ProtectedRoute;
