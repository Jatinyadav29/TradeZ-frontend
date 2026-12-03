import { describe, expect, it, vi } from "vitest";
import { clerkVerifier } from "../../src/lib/clerk.js";

type Verify = NonNullable<Parameters<typeof clerkVerifier>[0]["verify"]>;

const PROD = "https://trade-z-frontend.vercel.app";

function fakeVerify(azp?: string) {
  return vi.fn(async () => ({ sub: "user_1", azp, email: "a@b.dev" })) as unknown as Verify &
    ReturnType<typeof vi.fn>;
}

describe("clerkVerifier", () => {
  it("passes CORS_ORIGIN to Clerk as authorizedParties", async () => {
    const verify = fakeVerify(PROD);
    const v = clerkVerifier({ secretKey: "sk_test", authorizedParties: [PROD], verify });
    await expect(v("tok")).resolves.toEqual({ clerkId: "user_1", email: "a@b.dev" });
    expect(verify).toHaveBeenCalledWith("tok", { secretKey: "sk_test", authorizedParties: [PROD] });
  });

  it("with CORS_ORIGIN_REGEX, accepts a preview azp that matches", async () => {
    const v = clerkVerifier({
      secretKey: "sk_test",
      authorizedParties: [PROD],
      authorizedPartyRegex: /^https:\/\/trade-z-frontend-[a-z0-9-]+\.vercel\.app$/,
      verify: fakeVerify("https://trade-z-frontend-git-x.vercel.app"),
    });
    await expect(v("tok")).resolves.toMatchObject({ clerkId: "user_1" });
  });

  it("with CORS_ORIGIN_REGEX, rejects an azp outside the allowed origins", async () => {
    const v = clerkVerifier({
      secretKey: "sk_test",
      authorizedParties: [PROD],
      authorizedPartyRegex: /^https:\/\/trade-z-frontend-[a-z0-9-]+\.vercel\.app$/,
      verify: fakeVerify("https://evil.vercel.app"),
    });
    await expect(v("tok")).rejects.toThrow(/Unauthorized party/);
  });
});
