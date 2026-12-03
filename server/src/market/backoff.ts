/** Exponential backoff with full jitter: random in [base, min(max, base·2^attempt)]. */
export function backoffDelay(
  attempt: number,
  { baseMs = 1_000, maxMs = 60_000, random = Math.random } = {},
): number {
  const ceiling = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.round(baseMs + random() * (ceiling - baseMs));
}
