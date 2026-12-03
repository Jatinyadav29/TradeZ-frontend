/** Origin = scheme://host[:port]. Browsers never send a trailing slash, so strip one from config. */
export function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "");
}

/**
 * Compile CORS_ORIGIN_REGEX. It is always anchored (^…$) so "vercel\.app" can't match
 * "https://evil.com/?vercel.app". Returns undefined for an empty value.
 */
export function compileOriginRegex(source: string | undefined): RegExp | undefined {
  const s = source?.trim();
  if (!s) return undefined;
  const body = s.replace(/^\^/, "").replace(/\$$/, "");
  return new RegExp(`^(?:${body})$`);
}

export type OriginMatcher = (origin: string) => boolean;

/** True for an exact match from CORS_ORIGIN or a match of CORS_ORIGIN_REGEX. */
export function originMatcher(origins: string[], regex?: RegExp): OriginMatcher {
  const exact = new Set(origins.map(normalizeOrigin));
  return (origin) => exact.has(origin) || (regex?.test(origin) ?? false);
}
