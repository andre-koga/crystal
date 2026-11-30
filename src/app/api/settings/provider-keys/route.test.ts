import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE, GET, POST, PATCH } from "./route";

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  createAdminClient: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/lib/auth/dal", () => ({
  getAuthenticatedUser: mocks.getAuthenticatedUser,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

const user = { id: "user-1", email: "learner@example.com" };
const summary = {
  id: "key-row-1",
  provider: "openai",
  key_last4: "7890",
  default_model: "gpt-4.1-mini",
  is_default: true,
  created_at: "2026-11-30T12:00:00.000Z",
  last_verified_at: "2026-11-30T12:00:00.000Z",
};

function makeAdminClient(options?: {
  existing?: { is_default: boolean; default_model: string | null } | null;
  currentDefault?: { id: string } | null;
  saved?: typeof summary;
}) {
  const maybeResults = [
    options?.existing ?? null,
    options?.currentDefault ?? null,
  ];
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    neq: vi.fn(() => query),
    upsert: vi.fn((...args: unknown[]) => {
      void args;
      return query;
    }),
    update: vi.fn(() => query),
    delete: vi.fn(() => query),
    single: vi.fn(async () => ({
      data: options?.saved ?? summary,
      error: null,
    })),
    maybeSingle: vi.fn(async () => ({
      data: maybeResults.shift() ?? null,
      error: null,
    })),
  };
  return { db: { from: vi.fn(() => query) }, query };
}

function request(
  method: string,
  value?: unknown,
  headers: Record<string, string> = {},
) {
  return new NextRequest("http://localhost/api/settings/provider-keys", {
    method,
    headers: {
      origin: "http://localhost",
      ...(value === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  });
}

describe("provider key API", () => {
  beforeEach(() => {
    vi.stubEnv("KEY_ENCRYPTION_SECRET", Buffer.alloc(32, 7).toString("base64"));
    vi.stubEnv("KEY_ENCRYPTION_CURRENT_VERSION", "1");
    mocks.getAuthenticatedUser.mockResolvedValue(user);
    mocks.createAdminClient.mockReset();
    mocks.createClient.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("verifies, encrypts and stores a key without returning its plaintext", async () => {
    const apiKey = "sk-test-do-not-return-1234567890";
    const admin = makeAdminClient();
    mocks.createAdminClient.mockReturnValue(admin.db);
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(
      request("POST", {
        provider: "openai",
        apiKey,
        defaultModel: "gpt-4.1-mini",
      }),
    );
    const body = await response.json();
    const upsertedValue = admin.query.upsert.mock.calls[0]?.[0];
    expect(upsertedValue).toBeDefined();
    const upserted = upsertedValue as unknown as {
      key_last4: string;
      encrypted_key: string;
      iv: string;
      key_version: number;
      is_default: boolean;
    };

    expect(response.status).toBe(201);
    expect(body.key).toEqual(summary);
    expect(JSON.stringify(body)).not.toContain(apiKey);
    expect(JSON.stringify(body)).not.toContain("encrypted_key");
    expect(upserted.key_last4).toBe("7890");
    expect(upserted.encrypted_key).not.toBe(apiKey);
    expect(upserted.iv).not.toBe(apiKey);
    expect(upserted.key_version).toBe(1);
    expect(upserted.is_default).toBe(true);
    expect(JSON.stringify(upserted)).not.toContain(apiKey);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not persist a key rejected by the provider", async () => {
    const apiKey = "sk-test-rejected-secret";
    const admin = makeAdminClient();
    mocks.createAdminClient.mockReturnValue(admin.db);
    vi.stubGlobal(
      "fetch",
      async () => new Response(`provider says ${apiKey}`, { status: 401 }),
    );

    const response = await POST(
      request("POST", { provider: "openai", apiKey }),
    );
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error).toBe(
      "The provider rejected this key. Check it and try again.",
    );
    expect(JSON.stringify(body)).not.toContain(apiKey);
    expect(admin.db.from).not.toHaveBeenCalled();
  });

  it("rejects a cross-origin mutation before authenticating or reading the key", async () => {
    const response = await POST(
      request(
        "POST",
        { provider: "openai", apiKey: "sk-test-secret" },
        { origin: "https://attacker.example", "sec-fetch-site": "cross-site" },
      ),
    );

    expect(response.status).toBe(403);
    expect(mocks.getAuthenticatedUser).not.toHaveBeenCalled();
  });

  it("rejects a mutation with no Origin header", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/settings/provider-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: "openai",
          apiKey: "sk-test-secret",
        }),
      }),
    );

    expect(response.status).toBe(403);
    expect(mocks.getAuthenticatedUser).not.toHaveBeenCalled();
  });

  it("returns 401 for an unauthenticated key request", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue(null);
    const response = await POST(
      request("POST", { provider: "openai", apiKey: "sk-test-secret" }),
    );

    expect(response.status).toBe(401);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("lists only key metadata, never ciphertext", async () => {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      order: vi.fn(async () => ({ data: [summary], error: null })),
    };
    mocks.createClient.mockResolvedValue({ from: vi.fn(() => query) });

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.keys).toEqual([summary]);
    expect(JSON.stringify(body)).not.toContain("encrypted_key");
    expect(JSON.stringify(body)).not.toContain("iv");
  });

  it("updates only the signed-in user's default preference", async () => {
    const admin = makeAdminClient();
    mocks.createAdminClient.mockReturnValue(admin.db);
    // PATCH performs an existence lookup followed by a filtered update.
    admin.query.maybeSingle.mockResolvedValueOnce({
      data: { id: "key-row-1" },
      error: null,
    });

    const response = await PATCH(
      request("PATCH", { provider: "openai", makeDefault: true }),
    );

    expect(response.status).toBe(200);
    expect(admin.db.from).toHaveBeenCalledTimes(3);
    expect(admin.query.eq).toHaveBeenCalledWith("user_id", user.id);
  });

  it("validates provider names before deleting a key", async () => {
    const response = await DELETE(
      new NextRequest(
        "http://localhost/api/settings/provider-keys?provider=invalid",
        { method: "DELETE", headers: { origin: "http://localhost" } },
      ),
    );

    expect(response.status).toBe(400);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("removes a user's default key and promotes the next key", async () => {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      order: vi.fn(() => query),
      limit: vi.fn(() => query),
      maybeSingle: vi
        .fn()
        .mockResolvedValueOnce({ data: { is_default: true }, error: null })
        .mockResolvedValueOnce({
          data: { provider: "anthropic" },
          error: null,
        }),
      delete: vi.fn(() => query),
      update: vi.fn(() => query),
    };
    const admin = { from: vi.fn(() => query) };
    mocks.createAdminClient.mockReturnValue(admin);

    const response = await DELETE(
      new NextRequest(
        "http://localhost/api/settings/provider-keys?provider=openai",
        { method: "DELETE", headers: { origin: "http://localhost" } },
      ),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(query.delete).toHaveBeenCalledOnce();
    expect(query.update).toHaveBeenCalledWith({ is_default: true });
    expect(query.eq).toHaveBeenCalledWith("user_id", user.id);
  });
});
