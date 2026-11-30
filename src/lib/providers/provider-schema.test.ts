import { describe, expect, it } from "vitest";
import {
  providerSchema,
  saveProviderKeySchema,
  updateProviderKeySchema,
} from "./provider-schema";

describe("provider key request schemas", () => {
  it.each(["openai", "anthropic", "google", "openrouter"])(
    "accepts the supported provider %s",
    (provider) => {
      expect(providerSchema.safeParse(provider).success).toBe(true);
    },
  );

  it("rejects unsupported providers", () => {
    expect(providerSchema.safeParse("unknown-provider").success).toBe(false);
  });

  it("requires a bounded, non-empty API key", () => {
    expect(
      saveProviderKeySchema.safeParse({ provider: "openai", apiKey: "   " })
        .success,
    ).toBe(false);
    expect(
      saveProviderKeySchema.safeParse({
        provider: "openai",
        apiKey: "x".repeat(1025),
      }).success,
    ).toBe(false);
  });

  it("rejects client-supplied ownership or ciphertext fields", () => {
    expect(
      saveProviderKeySchema.safeParse({
        provider: "openai",
        apiKey: "sk-test-secret",
        user_id: "someone-else",
        encrypted_key: "forged",
      }).success,
    ).toBe(false);
  });

  it("bounds model names and accepts an optional model preference", () => {
    expect(
      saveProviderKeySchema.safeParse({
        provider: "google",
        apiKey: "gemini-test-secret",
        defaultModel: "gemini-2.5-flash",
      }).success,
    ).toBe(true);
    expect(
      updateProviderKeySchema.safeParse({
        provider: "google",
        defaultModel: "m".repeat(121),
      }).success,
    ).toBe(false);
  });

  it("rejects empty update requests", () => {
    expect(
      updateProviderKeySchema.safeParse({ provider: "openai" }).success,
    ).toBe(false);
  });
});
