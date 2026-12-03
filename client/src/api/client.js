// Thin fetch wrapper. All server calls go through here (RULES #13).

const DEV_FALLBACK_URL = "http://localhost:4000";

/**
 * VITE_API_URL is baked in at build time. In production a missing value must fail loudly:
 * silently calling localhost is exactly how the deployed app ends up with no data.
 */
export function resolveApiUrl(env) {
  const raw = (env.VITE_API_URL ?? "").trim();
  if (raw) return { baseUrl: raw.replace(/\/+$/, ""), configError: null };
  if (env.PROD) {
    return {
      baseUrl: null,
      configError:
        "VITE_API_URL is not set. Add it in Vercel → Settings → Environment Variables (e.g. https://tradez-api.onrender.com) and redeploy.",
    };
  }
  return { baseUrl: DEV_FALLBACK_URL, configError: null };
}

const { baseUrl: BASE_URL, configError } = resolveApiUrl(import.meta.env);

/** Non-null when the build is misconfigured; shown by <ApiStatusBanner>. */
export const API_CONFIG_ERROR = configError;
if (API_CONFIG_ERROR) console.error(`[TradeZ] ${API_CONFIG_ERROR}`);

/** GETs that take longer than this are aborted and retried (free Render instances sleep). */
export const REQUEST_TIMEOUT_MS = 15_000;

export const WAKING_MESSAGE =
  "Can't reach the TradeZ server. It may be waking up (up to a minute on the free plan) — try again.";

/**
 * Where the token comes from. <AuthBridge> assigns this synchronously while it renders (not in an
 * effect), so it is in place before any child — and any query — runs. Read lazily per request.
 * canRefresh: a 401 may just mean a stale cached Clerk token, so fetch a fresh one and retry once.
 */
const authSource = { getToken: async () => null, canRefresh: false };

/** Base URL of the API (null when the production build is misconfigured). Used by the quote socket. */
export const API_BASE_URL = BASE_URL;

/** Current token from whichever source <AuthBridge> registered (Clerk, demo, or none). */
export const getAuthToken = () => authSource.getToken();

/** Called by <AuthBridge> with Clerk's getToken or the demo token. */
export function setTokenGetter(fn, { canRefresh = false } = {}) {
  authSource.getToken = fn;
  authSource.canRefresh = canRefresh;
}

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function api(
  path,
  { method = "GET", body, query, form, auth = true } = {},
) {
  if (!BASE_URL) throw new ApiError(-1, "CONFIG", API_CONFIG_ERROR);

  const url = new URL(`${BASE_URL}/api/v1${path}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    }
  }
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const payload = form ?? (body !== undefined ? JSON.stringify(body) : undefined);

  const send = async (token) => {
    // Only reads time out: aborting a write could leave it applied without the client knowing.
    const signal = method === "GET" ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;
    try {
      return await fetch(url, {
        method,
        headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers,
        body: payload,
        signal,
      });
    } catch (err) {
      const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
      // status 0 = no HTTP response (offline, DNS, CORS block, or a sleeping server).
      throw new ApiError(0, timedOut ? "TIMEOUT" : "NETWORK", WAKING_MESSAGE);
    }
  };

  let res = await send(auth ? await authSource.getToken() : null);

  // A 401 means the server did nothing, so retrying (even a write) is safe. Once only.
  if (res.status === 401 && auth && authSource.canRefresh) {
    const fresh = await authSource.getToken({ skipCache: true }).catch(() => null);
    if (fresh) res = await send(fresh);
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(
      res.status,
      e.code ?? "HTTP_ERROR",
      e.message ?? res.statusText,
      e.details,
    );
  }
  return data;
}
