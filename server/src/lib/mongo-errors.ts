/** True for a MongoDB duplicate-key error (E11000), e.g. a concurrent upsert losing the race. */
export function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}
