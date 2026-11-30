import { beforeEach, describe, expect, it, vi } from "vitest";
import { createThreadInTopic, createUnplacedThread } from "./actions";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  createClient: vi.fn(),
  createAdminClient: vi.fn(),
  assertEntitlement: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("@/lib/auth/dal", () => ({
  requireUser: mocks.requireUser,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));
vi.mock("@/lib/billing/entitlements", () => {
  class EntitlementError extends Error {
    constructor(
      message: string,
      readonly status: 402 | 503 = 402,
    ) {
      super(message);
    }
  }
  return {
    assertEntitlement: mocks.assertEntitlement,
    EntitlementError,
  };
});
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

const user = { id: "aaaaaaaa-0000-4000-8000-000000000001" };
const topicId = "aaaaaaaa-0000-4000-8000-000000000010";
const threadId = "bbbbbbbb-0000-4000-8000-000000000020";

function makeClient(options?: {
  hasDefaultKey?: boolean;
  keyError?: boolean;
  ownsTopic?: boolean;
}) {
  const keyQuery = {
    select: vi.fn(() => keyQuery),
    eq: vi.fn(() => keyQuery),
    maybeSingle: vi.fn(async () => ({
      data: options?.hasDefaultKey === false ? null : { id: "key-1" },
      error: options?.keyError ? new Error("private database details") : null,
    })),
  };
  const topicQuery = {
    select: vi.fn(() => topicQuery),
    eq: vi.fn(() => topicQuery),
    maybeSingle: vi.fn(async () => ({
      data: options?.ownsTopic === false ? null : { id: topicId },
      error: null,
    })),
  };
  let inserted: unknown;
  const threadQuery = {
    insert: vi.fn((row: unknown) => {
      inserted = row;
      return threadQuery;
    }),
    select: vi.fn(() => threadQuery),
    single: vi.fn(async () => ({ data: { id: threadId }, error: null })),
  };
  const client = {
    from: vi.fn((table: string) => {
      if (table === "provider_keys") return keyQuery;
      if (table === "topics") return topicQuery;
      return threadQuery;
    }),
  };
  const admin = { from: vi.fn(() => threadQuery) };
  return {
    client,
    admin,
    keyQuery,
    topicQuery,
    threadQuery,
    getInserted: () => inserted,
  };
}

async function expectRedirect(action: Promise<unknown>, destination: string) {
  await expect(action).rejects.toThrow(`redirect:${destination}`);
}

describe("thread creation from graph", () => {
  beforeEach(() => {
    mocks.requireUser.mockResolvedValue(user);
    mocks.assertEntitlement.mockResolvedValue(undefined);
    mocks.redirect.mockImplementation((destination: string) => {
      throw new Error(`redirect:${destination}`);
    });
  });

  it("creates a thread attached to the selected topic", async () => {
    const db = makeClient();
    mocks.createClient.mockResolvedValue(db.client);
    mocks.createAdminClient.mockReturnValue(db.admin);

    await expectRedirect(createThreadInTopic(topicId), `/threads/${threadId}`);

    expect(db.getInserted()).toEqual({
      topic_id: topicId,
      title: "New thread",
      user_id: user.id,
    });
    expect(db.topicQuery.eq).toHaveBeenCalledWith("user_id", user.id);
    expect(db.threadQuery.insert).toHaveBeenCalledOnce();
  });

  it("rejects a topic the signed-in user does not own", async () => {
    const db = makeClient({ ownsTopic: false });
    mocks.createClient.mockResolvedValue(db.client);
    mocks.createAdminClient.mockReturnValue(db.admin);

    await expectRedirect(createThreadInTopic(topicId), "/");

    expect(db.threadQuery.insert).not.toHaveBeenCalled();
  });

  it("sends a user without a default BYOK key to key settings", async () => {
    const db = makeClient({ hasDefaultKey: false });
    mocks.createClient.mockResolvedValue(db.client);
    mocks.createAdminClient.mockReturnValue(db.admin);

    await expectRedirect(
      createUnplacedThread(),
      "/settings/api-keys?missing=1",
    );

    expect(db.threadQuery.insert).not.toHaveBeenCalled();
  });

  it("shows a recovery message when checking the default key fails", async () => {
    const db = makeClient({ keyError: true });
    mocks.createClient.mockResolvedValue(db.client);
    mocks.createAdminClient.mockReturnValue(db.admin);

    await expectRedirect(
      createUnplacedThread(),
      "/settings/api-keys?error=key-lookup",
    );

    expect(db.threadQuery.insert).not.toHaveBeenCalled();
  });

  it("creates a scratch thread without attaching it to a topic", async () => {
    const db = makeClient();
    mocks.createClient.mockResolvedValue(db.client);
    mocks.createAdminClient.mockReturnValue(db.admin);

    await expectRedirect(createUnplacedThread(), `/threads/${threadId}`);

    expect(db.getInserted()).toEqual({
      topic_id: null,
      title: "New thread",
      user_id: user.id,
    });
    expect(db.topicQuery.maybeSingle).not.toHaveBeenCalled();
  });

  it("redirects to the plan page when the thread allowance is exhausted", async () => {
    const db = makeClient();
    mocks.createClient.mockResolvedValue(db.client);
    mocks.createAdminClient.mockReturnValue(db.admin);
    const { EntitlementError } = await import("@/lib/billing/entitlements");
    mocks.assertEntitlement.mockRejectedValue(
      new EntitlementError("Free-plan thread limit reached.", 402),
    );

    await expectRedirect(createUnplacedThread(), "/upgrade?limit=threads");
    expect(db.admin.from).not.toHaveBeenCalled();
  });
});
