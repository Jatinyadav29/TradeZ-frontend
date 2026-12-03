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

let getToken = async () => null;

/** Called by <AuthBridge> with Clerk's getToken or the demo token. */
export function setTokenGetter(fn) {
  getToken = fn;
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
  if (auth) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";

  // Only reads time out: aborting a write could leave it applied without the client knowing.
  const timeout = method === "GET" ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal: timeout,
    });
  } catch (err) {
    const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
    // status 0 = no HTTP response (offline, DNS, CORS block, or a sleeping server).
    throw new ApiError(0, timedOut ? "TIMEOUT" : "NETWORK", WAKING_MESSAGE);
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
