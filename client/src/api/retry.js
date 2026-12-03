// Retry policy for the API. Only "no response" errors (status 0) are retried: that is what a
// sleeping free Render instance looks like. HTTP errors (4xx/5xx) carry a real answer.

/** ~1 min of retries on top of the request timeout covers a Render cold start. */
export const MAX_WAKE_RETRIES = 6;

export const isNoResponse = (err) => err?.status === 0;

export const shouldRetry = (failureCount, err) =>
  isNoResponse(err) && failureCount < MAX_WAKE_RETRIES;

/** 1s, 2s, 4s, 8s, then 10s. */
export const retryDelay = (attempt) => Math.min(1000 * 2 ** attempt, 10_000);

/** Same policy for calls made outside TanStack Query (e.g. starting the demo). */
export async function withWakeRetry(fn, { onRetry, sleep } = {}) {
  const wait = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!shouldRetry(attempt, err)) throw err;
      onRetry?.(attempt + 1, err);
      await wait(retryDelay(attempt));
    }
  }
}
