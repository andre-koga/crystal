import { z } from "zod";

export const providerSchema = z.enum([
  "openai",
  "anthropic",
  "google",
  "openrouter",
]);

export type Provider = z.infer<typeof providerSchema>;

export const saveProviderKeySchema = z
  .object({
    provider: providerSchema,
    apiKey: z.string().trim().min(8).max(1024),
    defaultModel: z.string().trim().max(120).optional(),
  })
  .strict();

export const updateProviderKeySchema = z
  .object({
    provider: providerSchema,
    defaultModel: z.string().trim().max(120).optional(),
    makeDefault: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.defaultModel !== undefined || value.makeDefault !== undefined,
    "Choose a model update or a default provider change.",
  );
