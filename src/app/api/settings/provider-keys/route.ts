import { NextResponse, type NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { reportServerError } from "@/lib/observability/safe-server-log";
import { encryptProviderKey } from "@/lib/security/provider-key-encryption";
import {
  providerSchema,
  saveProviderKeySchema,
  updateProviderKeySchema,
} from "@/lib/providers/provider-schema";
import {
  ProviderKeyVerificationError,
  verifyProviderKey,
} from "@/lib/providers/verify-provider-key";

const summaryColumns =
  "id,provider,key_last4,default_model,is_default,created_at,last_verified_at" as const;
const maxBodyBytes = 8 * 1024;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

async function readJson(request: NextRequest) {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > maxBodyBytes) return { tooLarge: true as const };

  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maxBodyBytes) {
    return { tooLarge: true as const };
  }

  try {
    return { tooLarge: false as const, value: JSON.parse(raw) as unknown };
  } catch {
    return { tooLarge: false as const, value: null };
  }
}

function internalError() {
  // Do not return database errors, keys, ciphertext, or environment details.
  reportServerError("provider_key.persistence_failed");
  return json({ error: "Could not save the API key. Please try again." }, 500);
}

function isSameOrigin(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return false;

  try {
    return new URL(origin).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Sign in to manage API keys." }, 401);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("provider_keys")
    .select(summaryColumns)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error) {
    reportServerError("provider_key.load_failed");
    return json({ error: "Could not load API keys." }, 500);
  }
  return json({ keys: data ?? [] });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request))
    return json({ error: "Invalid request origin." }, 403);
  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Sign in to manage API keys." }, 401);

  const body = await readJson(request);
  if (body.tooLarge) return json({ error: "Request is too large." }, 413);
  const parsed = saveProviderKeySchema.safeParse(body.value);
  if (!parsed.success) {
    return json(
      { error: "Check the provider, API key and model fields." },
      400,
    );
  }

  const { provider, apiKey, defaultModel } = parsed.data;
  let encrypted: ReturnType<typeof encryptProviderKey>;
  try {
    encrypted = encryptProviderKey(apiKey, { userId: user.id, provider });
  } catch {
    reportServerError("provider_key.encryption_failed");
    return json(
      {
        error: "Secure key storage is not configured. Please try again later.",
      },
      503,
    );
  }

  try {
    // This is a no-token model-list request. Do not store a key that fails verification.
    await verifyProviderKey(provider, apiKey);
  } catch (error) {
    if (error instanceof ProviderKeyVerificationError) {
      return json({ error: error.message }, error.status);
    }
    reportServerError("provider_key.verification_failed");
    return json(
      { error: "Could not verify the API key. Please try again." },
      503,
    );
  }

  const admin = createAdminClient();
  const { data: existing, error: existingError } = await admin
    .from("provider_keys")
    .select("is_default,default_model")
    .eq("user_id", user.id)
    .eq("provider", provider)
    .maybeSingle();
  if (existingError) return internalError();

  const { data: currentDefault, error: defaultError } = await admin
    .from("provider_keys")
    .select("id")
    .eq("user_id", user.id)
    .eq("is_default", true)
    .maybeSingle();
  if (defaultError) return internalError();

  const isDefault = existing?.is_default || !currentDefault;
  const row = {
    user_id: user.id,
    provider,
    ...encrypted,
    key_last4: apiKey.slice(-4),
    default_model:
      defaultModel === undefined
        ? (existing?.default_model ?? null)
        : defaultModel || null,
    is_default: isDefault,
    last_verified_at: new Date().toISOString(),
  };

  let result = await admin
    .from("provider_keys")
    .upsert(row, { onConflict: "user_id,provider" })
    .select(summaryColumns)
    .single();

  // Concurrent first-key saves can both observe no default. Keep one default,
  // and safely save the other key as non-default instead of losing the key.
  if (result.error?.code === "23505" && isDefault) {
    result = await admin
      .from("provider_keys")
      .upsert({ ...row, is_default: false }, { onConflict: "user_id,provider" })
      .select(summaryColumns)
      .single();
  }

  if (result.error || !result.data) return internalError();
  return json({ key: result.data }, existing ? 200 : 201);
}

export async function PATCH(request: NextRequest) {
  if (!isSameOrigin(request))
    return json({ error: "Invalid request origin." }, 403);
  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Sign in to manage API keys." }, 401);

  const body = await readJson(request);
  if (body.tooLarge) return json({ error: "Request is too large." }, 413);
  const parsed = updateProviderKeySchema.safeParse(body.value);
  if (!parsed.success) {
    return json({ error: "Check the provider and model fields." }, 400);
  }

  const { provider, defaultModel, makeDefault } = parsed.data;
  const admin = createAdminClient();
  const { data: current, error: currentError } = await admin
    .from("provider_keys")
    .select("id")
    .eq("user_id", user.id)
    .eq("provider", provider)
    .maybeSingle();
  if (currentError) return internalError();
  if (!current) return json({ error: "That provider key was not found." }, 404);

  if (makeDefault === true) {
    const { error } = await admin
      .from("provider_keys")
      .update({ is_default: false })
      .eq("user_id", user.id)
      .eq("is_default", true)
      .neq("provider", provider);
    if (error) return internalError();
  }

  const update: { default_model?: string | null; is_default?: boolean } = {};
  if (defaultModel !== undefined) update.default_model = defaultModel || null;
  if (makeDefault !== undefined) update.is_default = makeDefault;

  const { data, error } = await admin
    .from("provider_keys")
    .update(update)
    .eq("user_id", user.id)
    .eq("provider", provider)
    .select(summaryColumns)
    .single();

  if (error || !data) return internalError();
  return json({ key: data });
}

export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request))
    return json({ error: "Invalid request origin." }, 403);
  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Sign in to manage API keys." }, 401);

  const provider = providerSchema.safeParse(
    request.nextUrl.searchParams.get("provider"),
  );
  if (!provider.success)
    return json({ error: "Choose a valid provider." }, 400);

  const admin = createAdminClient();
  const { data: existing, error: findError } = await admin
    .from("provider_keys")
    .select("is_default")
    .eq("user_id", user.id)
    .eq("provider", provider.data)
    .maybeSingle();
  if (findError) return internalError();
  if (!existing)
    return json({ error: "That provider key was not found." }, 404);

  const { error: deleteError } = await admin
    .from("provider_keys")
    .delete()
    .eq("user_id", user.id)
    .eq("provider", provider.data);
  if (deleteError) return internalError();

  if (existing.is_default) {
    const { data: nextDefault, error: nextError } = await admin
      .from("provider_keys")
      .select("provider")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (nextError) return internalError();

    if (nextDefault) {
      const { error } = await admin
        .from("provider_keys")
        .update({ is_default: true })
        .eq("user_id", user.id)
        .eq("provider", nextDefault.provider);
      if (error) return internalError();
    }
  }

  return json({ ok: true });
}
