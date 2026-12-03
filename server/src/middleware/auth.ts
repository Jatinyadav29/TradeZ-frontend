import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import { AppError } from "../lib/errors.js";
import { getCache } from "../lib/cache.js";
import { upsertClerkUser, type ClerkIdentity } from "../services/user.service.js";

/** Verifies a Clerk session token and returns the identity, or throws. Injected for testability. */
export type ClerkVerifier = (token: string) => Promise<ClerkIdentity>;

export interface AuthOptions {
  verifyClerkToken: ClerkVerifier;
  demoSecret: string;
}

interface DemoClaims {
  kind: "demo";
  sub: string;
}

/** clerkId → userId, so only a user's first request (per TTL) writes to the database. */
export const USER_ID_CACHE_TTL_SECONDS = 600;
const userIdKey = (clerkId: string) => `uid:clerk:${clerkId}`;

async function resolveClerkUserId(identity: ClerkIdentity): Promise<Types.ObjectId> {
  const cache = getCache();
  const key = userIdKey(identity.clerkId);
  try {
    const hit = await cache.get(key);
    if (hit && Types.ObjectId.isValid(hit)) return new Types.ObjectId(hit);
  } catch {
    // Cache down → fall through to the database (cache is never a dependency).
  }
  const user = await upsertClerkUser(identity);
  cache.set(key, String(user._id), USER_ID_CACHE_TTL_SECONDS).catch(() => undefined);
  return user._id;
}

function readBearer(header: string | undefined): string | null {
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

function tryDemoToken(token: string, secret: string): DemoClaims | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof payload === "object" && payload.kind === "demo" && typeof payload.sub === "string") {
      return { kind: "demo", sub: payload.sub };
    }
    return null;
  } catch {
    return null;
  }
}

export interface AuthContext {
  userId: Types.ObjectId;
  isDemo: boolean;
}

/**
 * Token → user, shared by the REST middleware and the quote socket (ADR-29). Throws 401 AppError.
 */
export async function authenticateToken(
  token: string,
  { verifyClerkToken, demoSecret }: AuthOptions,
): Promise<AuthContext> {
  const demo = tryDemoToken(token, demoSecret);
  if (demo) {
    if (!Types.ObjectId.isValid(demo.sub)) throw AppError.unauthorized("Invalid demo token");
    return { userId: new Types.ObjectId(demo.sub), isDemo: true };
  }

  let identity: ClerkIdentity;
  try {
    identity = await verifyClerkToken(token);
  } catch {
    throw AppError.unauthorized("Invalid or expired token");
  }
  return { userId: await resolveClerkUserId(identity), isDemo: false };
}

export function requireAuth(opts: AuthOptions): RequestHandler {
  return async (req, _res, next) => {
    const token = readBearer(req.headers.authorization);
    if (!token) throw AppError.unauthorized();
    req.auth = await authenticateToken(token, opts);
    next();
  };
}

/** Demo user is read-only (ADR-3). Mount after requireAuth. */
export const blockDemoWrites: RequestHandler = (req, _res, next) => {
  if (req.auth?.isDemo && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    throw AppError.forbidden(
      "DEMO_READ_ONLY",
      "The demo account is read-only. Sign up to add trades.",
    );
  }
  next();
};

export function authed(req: { auth?: { userId: Types.ObjectId; isDemo: boolean } }) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}
