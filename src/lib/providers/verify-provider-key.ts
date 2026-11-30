import "server-only";
import type { Provider } from "./provider-schema";

type FailureCode = "invalid_key" | "rate_limited" | "unavailable";

const messages: Record<FailureCode, string> = {
  invalid_key: "The provider rejected this key. Check it and try again.",
  rate_limited: "The provider is temporarily rate-limited. Try again shortly.",
  unavailable: "Could not verify the key right now. Try again shortly.",
};

export class ProviderKeyVerificationError extends Error {
  constructor(
    readonly code: FailureCode,
    readonly status: number,
  ) {
    super(messages[code]);
    this.name = "ProviderKeyVerificationError";
  }
}

type ProviderRequest = Pick<RequestInit, "headers"> & { url: string };

const endpoints: Record<Provider, (apiKey: string) => ProviderRequest> = {
  openai: (apiKey) => ({
    url: "https://api.openai.com/v1/models?limit=1",
    headers: { authorization: `Bearer ${apiKey}` },
  }),
  anthropic: (apiKey) => ({
    url: "https://api.anthropic.com/v1/models?limit=1",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
  }),
  google: (apiKey) => ({
    url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
    headers: { "x-goog-api-key": apiKey },
  }),
  openrouter: (apiKey) => ({
    url: "https://openrouter.ai/api/v1/auth/key",
    headers: { authorization: `Bearer ${apiKey}` },
  }),
};

/**
 * Validate a key with each provider's model-list endpoint. This does not send a
 * prompt or consume model tokens. Never place a key in a URL or error message.
 */
export async function verifyProviderKey(
  provider: Provider,
  apiKey: string,
  fetcher: typeof fetch = fetch,
) {
  const request = endpoints[provider](apiKey);
  let response: Response;

  try {
    response = await fetcher(request.url, {
      headers: request.headers,
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new ProviderKeyVerificationError("unavailable", 503);
  }

  if (response.ok) return;
  if (response.status === 401 || response.status === 403) {
    throw new ProviderKeyVerificationError("invalid_key", 400);
  }
  if (response.status === 429) {
    throw new ProviderKeyVerificationError("rate_limited", 429);
  }
  throw new ProviderKeyVerificationError("unavailable", 503);
}
