// Thin fetch wrapper. All server calls go through here (RULES #13).
const BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:4000"
).replace(/\/$/, "");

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

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK",
      "Can't reach the TradeZ server. Is it running?",
    );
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
