"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Provider } from "@/lib/providers/provider-schema";

const providers: { id: Provider; name: string; modelHint: string }[] = [
  { id: "openai", name: "OpenAI", modelHint: "e.g. gpt-4.1-mini" },
  { id: "anthropic", name: "Anthropic", modelHint: "e.g. claude-sonnet-4-5" },
  { id: "google", name: "Google Gemini", modelHint: "e.g. gemini-2.5-flash" },
  {
    id: "openrouter",
    name: "OpenRouter",
    modelHint: "e.g. openai/gpt-4.1-mini",
  },
];

export type ProviderKeySummary = {
  id: string;
  provider: Provider;
  key_last4: string;
  default_model: string | null;
  is_default: boolean;
  created_at: string;
  last_verified_at: string | null;
};

async function readResponse(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "string"
        ? body.error
        : "The request failed. Please try again.";
    throw new Error(message);
  }
  return body as { key?: ProviderKeySummary; keys?: ProviderKeySummary[] };
}

export function ProviderKeysManager({
  initialKeys,
  showMissingKeyNotice,
  showKeyLookupError,
}: {
  initialKeys: ProviderKeySummary[];
  showMissingKeyNotice: boolean;
  showKeyLookupError: boolean;
}) {
  const [keys, setKeys] = useState(initialKeys);
  const [modelDrafts, setModelDrafts] = useState<Record<string, string>>(
    Object.fromEntries(
      initialKeys.map((key) => [key.provider, key.default_model ?? ""]),
    ),
  );
  const [provider, setProvider] = useState<Provider>("openai");
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingProvider, setPendingProvider] = useState<Provider | null>(null);

  const selectedProvider = providers.find((item) => item.id === provider)!;

  async function saveKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch("/api/settings/provider-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          apiKey,
          defaultModel: defaultModel.trim() || undefined,
        }),
      });
      const result = await readResponse(response);
      const savedKey = result.key;
      if (!savedKey)
        throw new Error("The API key was not saved. Please try again.");

      setKeys((current) => [
        ...current.filter((key) => key.provider !== savedKey.provider),
        savedKey,
      ]);
      setModelDrafts((current) => ({
        ...current,
        [savedKey.provider]: savedKey.default_model ?? "",
      }));
      setApiKey("");
      toast.success(
        "Key verified and saved. Crystal does not retain its plaintext.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save the key.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function updateKey(
    target: ProviderKeySummary,
    change: { defaultModel?: string; makeDefault?: boolean },
  ) {
    setPendingProvider(target.provider);
    try {
      const response = await fetch("/api/settings/provider-keys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: target.provider, ...change }),
      });
      const result = await readResponse(response);
      const updatedKey = result.key;
      if (!updatedKey) throw new Error("Could not update this key.");
      setKeys((current) =>
        current.map((key) =>
          key.provider === updatedKey.provider
            ? updatedKey
            : change.makeDefault
              ? { ...key, is_default: false }
              : key,
        ),
      );
      toast.success(
        change.makeDefault
          ? "Default provider updated."
          : "Model preference saved.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not update this key.",
      );
    } finally {
      setPendingProvider(null);
    }
  }

  async function removeKey(target: ProviderKeySummary) {
    if (
      !window.confirm(
        `Remove your ${providers.find((item) => item.id === target.provider)?.name} key?`,
      )
    ) {
      return;
    }
    setPendingProvider(target.provider);
    try {
      const response = await fetch(
        `/api/settings/provider-keys?provider=${encodeURIComponent(target.provider)}`,
        { method: "DELETE" },
      );
      await readResponse(response);
      setKeys((current) => {
        const remaining = current.filter(
          (key) => key.provider !== target.provider,
        );
        if (target.is_default && remaining.length > 0) {
          const nextDefault = remaining.reduce((oldest, key) =>
            key.created_at < oldest.created_at ? key : oldest,
          );
          return remaining.map((key) => ({
            ...key,
            is_default: key.id === nextDefault.id,
          }));
        }
        return remaining;
      });
      setModelDrafts((current) => {
        const next = { ...current };
        delete next[target.provider];
        return next;
      });
      toast.success("API key removed.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not remove this key.",
      );
    } finally {
      setPendingProvider(null);
    }
  }

  return (
    <div className="grid w-full max-w-3xl gap-6">
      {showMissingKeyNotice && (
        <p
          className="border-primary/30 bg-primary/5 rounded-lg border p-4 text-sm"
          role="status"
        >
          Add and verify a default provider key to start your first tutoring
          thread. When you&apos;re ready, return to your graph and choose New
          thread. Model charges go directly to your provider.
          <Link
            href="/"
            className="text-primary ml-1 font-medium underline underline-offset-4"
          >
            Back to your graph
          </Link>
        </p>
      )}
      {showKeyLookupError && (
        <p
          className="text-destructive border-destructive/30 rounded-lg border p-4 text-sm"
          role="alert"
        >
          Crystal couldn&apos;t check your default provider key. Refresh and try
          again before starting a thread.
        </p>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Add a provider key</CardTitle>
          <p className="text-muted-foreground text-sm">
            Crystal checks the key with a provider model-list request—no chat
            tokens are used. It is saved only after verification.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveKey} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="provider">Provider</Label>
              <select
                id="provider"
                className="border-input bg-background focus-visible:ring-ring h-9 rounded-lg border px-3 text-sm outline-none focus-visible:ring-2"
                value={provider}
                onChange={(event) => {
                  const nextProvider = event.target.value as Provider;
                  setProvider(nextProvider);
                  setDefaultModel(modelDrafts[nextProvider] ?? "");
                }}
              >
                {providers.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="api-key">API key</Label>
              <Input
                id="api-key"
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                required
                minLength={8}
                maxLength={1024}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder="Paste your key"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="default-model">Default model (optional)</Label>
              <Input
                id="default-model"
                autoComplete="off"
                maxLength={120}
                value={defaultModel}
                onChange={(event) => setDefaultModel(event.target.value)}
                placeholder={selectedProvider.modelHint}
              />
            </div>
            <p className="text-muted-foreground text-xs">
              Keys are encrypted before storage and never sent back to your
              browser. Provider requests run only through Crystal&apos;s server.
            </p>
            <Button type="submit" disabled={saving || apiKey.trim().length < 8}>
              {saving ? "Verifying and saving…" : "Verify and save key"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <section className="grid gap-3" aria-labelledby="saved-keys-title">
        <h2 id="saved-keys-title" className="text-lg font-medium">
          Saved keys
        </h2>
        {keys.length === 0 ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-sm">
            No provider keys yet. Add one above to start a tutoring thread.
          </p>
        ) : (
          keys.map((key) => {
            const label =
              providers.find((item) => item.id === key.provider)?.name ??
              key.provider;
            return (
              <Card key={key.id} size="sm">
                <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      <span>{label}</span>
                      <span className="text-muted-foreground font-mono text-xs">
                        •••• {key.key_last4}
                      </span>
                      {key.is_default && (
                        <span className="bg-secondary text-secondary-foreground rounded-full px-2 py-0.5 text-xs">
                          Default
                        </span>
                      )}
                    </div>
                    <p className="text-muted-foreground mt-1 truncate text-xs">
                      {key.default_model || "Provider default model"}
                    </p>
                    <div className="mt-3 flex max-w-md items-center gap-2">
                      <Input
                        aria-label={`${label} default model`}
                        maxLength={120}
                        value={modelDrafts[key.provider] ?? ""}
                        onChange={(event) =>
                          setModelDrafts((current) => ({
                            ...current,
                            [key.provider]: event.target.value,
                          }))
                        }
                        placeholder={
                          providers.find((item) => item.id === key.provider)
                            ?.modelHint
                        }
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pendingProvider !== null}
                        onClick={() =>
                          updateKey(key, {
                            defaultModel: modelDrafts[key.provider] ?? "",
                          })
                        }
                      >
                        Save model
                      </Button>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {!key.is_default && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pendingProvider !== null}
                        onClick={() => updateKey(key, { makeDefault: true })}
                      >
                        Make default
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={pendingProvider !== null}
                      onClick={() => removeKey(key)}
                    >
                      Remove
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </section>
    </div>
  );
}
