import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import type { ClerkVerifier } from "../src/middleware/auth.js";

export const TEST_DEMO_SECRET = "test-demo-secret-test-demo-secret-1234";

/** Fake Clerk: token "clerk:<id>" verifies as clerkId <id>; anything else fails. */
export const fakeClerk: ClerkVerifier = async (token) => {
  if (!token.startsWith("clerk:")) throw new Error("bad token");
  return { clerkId: token.slice(6), email: `${token.slice(6)}@test.dev` };
};

export function testApp() {
  return createApp({
    verifyClerkToken: fakeClerk,
    demoSecret: TEST_DEMO_SECRET,
    corsOrigins: ["http://localhost:5173"],
    rateLimit: false,
  });
}

export function demoToken(userId: string, secret = TEST_DEMO_SECRET) {
  return jwt.sign({ kind: "demo", sub: userId }, secret, { algorithm: "HS256", expiresIn: "2h" });
}
