import { verifyToken } from "@clerk/express";
import type { ClerkVerifier } from "../middleware/auth.js";

export function clerkVerifier(secretKey: string): ClerkVerifier {
  return async (token) => {
    const payload = await verifyToken(token, { secretKey });
    const email = typeof payload.email === "string" ? payload.email : undefined;
    const name = typeof payload.name === "string" ? payload.name : undefined;
    return { clerkId: payload.sub, email, name };
  };
}
