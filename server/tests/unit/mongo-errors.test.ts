import { describe, expect, it } from "vitest";
import { isDuplicateKeyError } from "../../src/lib/mongo-errors.js";

describe("isDuplicateKeyError", () => {
  it("matches E11000", () => {
    expect(isDuplicateKeyError(Object.assign(new Error("E11000 dup key"), { code: 11000 }))).toBe(
      true,
    );
    expect(isDuplicateKeyError({ code: 11000 })).toBe(true);
  });
  it("ignores everything else", () => {
    expect(isDuplicateKeyError(new Error("boom"))).toBe(false);
    expect(isDuplicateKeyError({ code: 11001 })).toBe(false);
    expect(isDuplicateKeyError({ code: "11000" })).toBe(false);
    expect(isDuplicateKeyError(null)).toBe(false);
    expect(isDuplicateKeyError(undefined)).toBe(false);
  });
});
