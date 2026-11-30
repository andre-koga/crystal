import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/dal";
import { providerSchema } from "@/lib/providers/provider-schema";
import { ProviderKeysManager } from "./provider-keys-manager";

export const metadata = { title: "API keys · Crystal" };

async function APIKeysSettings() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("provider_keys")
    .select(
      "id,provider,key_last4,default_model,is_default,created_at,last_verified_at",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Could not load your saved API keys. Refresh the page and try again.
      </p>
    );
  }

  const initialKeys = (data ?? []).flatMap((key) => {
    const provider = providerSchema.safeParse(key.provider);
    return provider.success ? [{ ...key, provider: provider.data }] : [];
  });

  return <ProviderKeysManager initialKeys={initialKeys} />;
}

export default function APIKeysPage() {
  return (
    <main className="flex flex-1 flex-col items-center px-4 py-10 sm:px-6">
      <div className="w-full max-w-3xl">
        <Link
          href="/"
          className="text-primary mb-6 inline-flex h-8 items-center text-sm hover:underline"
        >
          ← Back to Crystal
        </Link>
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight">
            Your AI keys
          </h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Bring your own key. Crystal does not provide model access or charge
            you for model tokens.
          </p>
        </div>
        <Suspense
          fallback={
            <p className="text-muted-foreground text-sm" aria-live="polite">
              Loading your saved keys…
            </p>
          }
        >
          <APIKeysSettings />
        </Suspense>
      </div>
    </main>
  );
}
