import { describe, expect, it } from "vitest";
import {
  ProviderKeyVerificationError,
  verifyProviderKey,
} from "./verify-provider-key";
import type { Provider } from "./provider-schema";

const secret = "provider-secret-do-not-log";

const providers: {
  provider: Provider;
  url: string;
  header: string;
  credential: string;
}[] = [
  {
    provider: "openai",
    url: "https://api.openai.com/v1/models?limit=1",
    header: "authorization",
    credential: `Bearer ${secret}`,
  },
  {
    provider: "anthropic",
    url: "https://api.anthropic.com/v1/models?limit=1",
    header: "x-api-key",
    credential: secret,
  },
  {
    provider: "google",
    url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
    header: "x-goog-api-key",
    credential: secret,
  },
  {
    provider: "openrouter",
    url: "https://openrouter.ai/api/v1/auth/key",
    header: "authorization",
    credential: `Bearer ${secret}`,
  },
];

describe("verifyProviderKey", () => {
  it.each(providers)(
    "checks $provider without sending a prompt",
    async (testCase) => {
      const calls: { input: RequestInfo | URL; init?: RequestInit }[] = [];
      const fetcher: typeof fetch = async (input, init) => {
        calls.push({ input, init });
        return new Response(null, { status: 200 });
      };

      await verifyProviderKey(testCase.provider, secret, fetcher);

      expect(calls).toHaveLength(1);
      expect(calls[0].input).toBe(testCase.url);
      expect(String(calls[0].input)).not.toContain(secret);
      expect(calls[0].init?.method).toBe("GET");
      expect(calls[0].init?.body).toBeUndefined();
      expect(calls[0].init?.cache).toBe("no-store");
      expect(new Headers(calls[0].init?.headers).get(testCase.header)).toBe(
        testCase.credential,
      );
    },
  );

  it("returns a safe invalid-key message without exposing the provider body", async () => {
    const fetcher: typeof fetch = async () =>
      new Response(`invalid key ${secret}`, { status: 401 });

    const result = verifyProviderKey("openai", secret, fetcher);
    await expect(result).rejects.toMatchObject<
      Partial<ProviderKeyVerificationError>
    >({
      code: "invalid_key",
      status: 400,
      message: "The provider rejected this key. Check it and try again.",
    });
    await expect(result).rejects.not.toThrow(secret);
  });

  it("uses a retryable message for provider rate limits", async () => {
    const fetcher: typeof fetch = async () =>
      new Response("private provider response", { status: 429 });

    await expect(
      verifyProviderKey("google", secret, fetcher),
    ).rejects.toMatchObject({
      code: "rate_limited",
      status: 429,
      message: "The provider is temporarily rate-limited. Try again shortly.",
    });
  });

  it("does not surface transport errors", async () => {
    const fetcher: typeof fetch = async () => {
      throw new Error(`network failed for ${secret}`);
    };

    await expect(
      verifyProviderKey("openrouter", secret, fetcher),
    ).rejects.toMatchObject({
      code: "unavailable",
      status: 503,
      message: "Could not verify the key right now. Try again shortly.",
    });
  });
});
