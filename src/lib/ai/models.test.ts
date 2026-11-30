import { describe, expect, it } from "vitest";
import { DEFAULT_MODELS, createLanguageModel } from "./models";
import type { Provider } from "@/lib/providers/provider-schema";

const providers: Provider[] = ["openai", "anthropic", "google", "openrouter"];

describe("BYOK model factory", () => {
  it.each(providers)(
    "constructs a server model for %s without network access",
    (provider) => {
      const model = createLanguageModel(
        provider,
        "fake-test-key",
        DEFAULT_MODELS[provider],
      );

      expect(typeof model === "string" ? model : model.modelId).toBe(
        DEFAULT_MODELS[provider],
      );
      if (typeof model !== "string") expect(model.provider).toBeTruthy();
    },
  );
});
