import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  decryptProviderKey,
  type EncryptedProviderKey,
} from "@/lib/security/provider-key-encryption";
import { providerSchema, type Provider } from "@/lib/providers/provider-schema";

export const DEFAULT_MODELS: Record<Provider, string> = {
  openai: "gpt-4.1-mini",
  anthropic: "claude-sonnet-4-5",
  google: "gemini-2.5-flash",
  openrouter: "openai/gpt-4.1-mini",
};

export class ProviderKeyNotFoundError extends Error {
  constructor() {
    super(
      "Add and verify a provider key in Settings before starting a tutoring thread.",
    );
    this.name = "ProviderKeyNotFoundError";
  }
}

export class ProviderKeyUnreadableError extends Error {
  constructor() {
    super(
      "The saved provider key could not be opened. Remove it and add it again in Settings.",
    );
    this.name = "ProviderKeyUnreadableError";
  }
}

export function createLanguageModel(
  provider: Provider,
  apiKey: string,
  modelId: string,
): LanguageModel {
  switch (provider) {
    case "openai":
      return createOpenAI({ apiKey })(modelId);
    case "anthropic":
      return createAnthropic({ apiKey })(modelId);
    case "google":
      return createGoogle({ apiKey })(modelId);
    case "openrouter":
      return createOpenRouter({ apiKey })(modelId);
  }
}

export async function loadLanguageModelForUser(
  userId: string,
  pinnedProvider: Provider | null,
  pinnedModel: string | null,
) {
  const admin = createAdminClient();
  const selection = admin
    .from("provider_keys")
    .select("provider,encrypted_key,iv,key_version,default_model")
    .eq("user_id", userId);
  const { data, error } = pinnedProvider
    ? await selection.eq("provider", pinnedProvider).maybeSingle()
    : await selection.eq("is_default", true).maybeSingle();

  if (error) throw new ProviderKeyNotFoundError();
  if (!data) throw new ProviderKeyNotFoundError();

  const providerResult = providerSchema.safeParse(data.provider);
  if (!providerResult.success) throw new ProviderKeyNotFoundError();
  const provider = providerResult.data;

  let apiKey: string;
  try {
    apiKey = decryptProviderKey(data as EncryptedProviderKey, {
      userId,
      provider,
    });
  } catch {
    throw new ProviderKeyUnreadableError();
  }

  const modelId = pinnedModel || data.default_model || DEFAULT_MODELS[provider];
  return {
    provider,
    modelId,
    model: createLanguageModel(provider, apiKey, modelId),
  };
}
