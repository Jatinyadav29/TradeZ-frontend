import { verifyToken } from "@clerk/express";
import type { ClerkVerifier } from "../middleware/auth.js";
import { originMatcher } from "./cors.js";

type VerifyFn = typeof verifyToken;

export interface ClerkVerifierOptions {
  secretKey: string;
  /** Frontend origins allowed to mint tokens (CORS_ORIGIN). */
  authorizedParties: string[];
  /** CORS_ORIGIN_REGEX. Clerk only takes a fixed list, so with a regex we check `azp` ourselves. */
  authorizedPartyRegex?: RegExp;
  /** Injected in tests. */
  verify?: VerifyFn;
}

export function clerkVerifier({
  secretKey,
  authorizedParties,
  authorizedPartyRegex,
  verify = verifyToken,
}: ClerkVerifierOptions): ClerkVerifier {
  const isAllowed = originMatcher(authorizedParties, authorizedPartyRegex);
  return async (token) => {
    const payload = await verify(token, {
      secretKey,
      // Same rule as Clerk's authorizedParties: only checked when the token carries azp.
      ...(authorizedPartyRegex ? {} : { authorizedParties }),
    });
    if (authorizedPartyRegex && typeof payload.azp === "string" && !isAllowed(payload.azp)) {
      throw new Error(`Unauthorized party: ${payload.azp}`);
    }
    const email = typeof payload.email === "string" ? payload.email : undefined;
    const name = typeof payload.name === "string" ? payload.name : undefined;
    return { clerkId: payload.sub, email, name };
  };
}
