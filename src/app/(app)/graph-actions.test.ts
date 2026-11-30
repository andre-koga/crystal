import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTopic,
  deleteTopic,
  linkTopics,
  renameTopic,
  saveTopicPosition,
  unlinkTopics,
  updateTopicSummary,
} from "./graph-actions";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  createAdminClient: vi.fn(),
  revalidatePath: vi.fn(),
  assertEntitlement: vi.fn(),
}));

vi.mock("@/lib/auth/dal", () => ({
  requireUser: mocks.requireUser,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));
vi.mock("@/lib/billing/entitlements", () => ({
  assertEntitlement: mocks.assertEntitlement,
  EntitlementError: class EntitlementError extends Error {},
}));
vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

const user = { id: "aaaaaaaa-0000-4000-8000-000000000001" };
const topicA = "aaaaaaaa-0000-4000-8000-000000000010";
const topicB = "bbbbbbbb-0000-4000-8000-000000000020";
const edgeId = "cccccccc-0000-4000-8000-000000000030";

describe("knowledge graph server actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createAdminClient.mockReset();
    mocks.assertEntitlement.mockReset().mockResolvedValue(undefined);
    mocks.requireUser.mockResolvedValue(user);
  });

  it("validates topic titles before querying the database", async () => {
    const result = await createTopic({ title: "  ", parentId: null });

    expect(result).toEqual({
      ok: false,
      error: "Enter a topic name and choose a valid parent.",
    });
    expect(mocks.requireUser).not.toHaveBeenCalled();
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("creates a top-level topic for the authenticated user", async () => {
    const insert = vi.fn((row: unknown) => {
      void row;
      return Promise.resolve({ error: null });
    });
    const client = { from: vi.fn(() => ({ insert })) };
    mocks.createAdminClient.mockReturnValue(client);

    const result = await createTopic({ title: "  Biology  ", parentId: null });

    expect(result).toEqual({ ok: true });
    expect(insert).toHaveBeenCalledWith({
      user_id: user.id,
      title: "Biology",
      parent_id: null,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/");
  });

  it("blocks topic creation at the entitlement boundary before writing", async () => {
    const { EntitlementError } = await import("@/lib/billing/entitlements");
    mocks.assertEntitlement.mockRejectedValue(
      new EntitlementError("Free-plan topic limit reached.", 402),
    );

    const result = await createTopic({ title: "Chemistry", parentId: null });

    expect(result).toEqual({
      ok: false,
      error: "Free-plan topic limit reached.",
    });
    expect(mocks.assertEntitlement).toHaveBeenCalledWith(
      user.id,
      "topic.create",
    );
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it("does not create a child under another user's topic", async () => {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    };
    const client = { from: vi.fn(() => query) };
    mocks.createAdminClient.mockReturnValue(client);

    const result = await createTopic({ title: "Optics", parentId: topicB });

    expect(result).toEqual({
      ok: false,
      error: "The parent topic was not found.",
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("renames only a topic belonging to the authenticated user", async () => {
    const filters: [string, string][] = [];
    const query = {
      update: vi.fn((values: unknown) => {
        void values;
        return query;
      }),
      eq: vi.fn((field: string, value: string) => {
        filters.push([field, value]);
        return query;
      }),
      select: vi.fn(() => query),
      maybeSingle: vi.fn(async () => ({ data: { id: topicA }, error: null })),
    };
    const client = { from: vi.fn(() => query) };
    mocks.createAdminClient.mockReturnValue(client);

    const result = await renameTopic({ topicId: topicA, title: "Mechanics" });

    expect(result).toEqual({ ok: true });
    expect(filters).toContainEqual(["id", topicA]);
    expect(filters).toContainEqual(["user_id", user.id]);
  });

  it("saves a topic summary through an owner-filtered update", async () => {
    const filters: [string, string][] = [];
    let updated: unknown;
    const query = {
      update: vi.fn((values: unknown) => {
        updated = values;
        return query;
      }),
      eq: vi.fn((field: string, value: string) => {
        filters.push([field, value]);
        return query;
      }),
      select: vi.fn(() => query),
      maybeSingle: vi.fn(async () => ({ data: { id: topicA }, error: null })),
    };
    mocks.createAdminClient.mockReturnValue({ from: vi.fn(() => query) });

    const result = await updateTopicSummary({
      topicId: topicA,
      summary: "  A learner-written summary.  ",
    });

    expect(result).toEqual({ ok: true });
    expect(updated).toEqual({ summary: "A learner-written summary." });
    expect(filters).toContainEqual(["id", topicA]);
    expect(filters).toContainEqual(["user_id", user.id]);
  });

  it("rejects non-finite or extreme canvas positions", async () => {
    const result = await saveTopicPosition({
      topicId: topicA,
      x: Number.POSITIVE_INFINITY,
      y: 0,
    });

    expect(result.ok).toBe(false);
    expect(mocks.requireUser).not.toHaveBeenCalled();
  });

  it("checks ownership of both topics before creating a related link", async () => {
    const topicQuery = {
      select: vi.fn(() => topicQuery),
      eq: vi.fn(() => topicQuery),
      in: vi.fn(async () => ({ data: [{ id: topicA }], error: null })),
    };
    const edgeInsert = vi.fn((row: unknown) => {
      void row;
      return Promise.resolve({ error: null });
    });
    const client = {
      from: vi.fn((table: string) =>
        table === "topics" ? topicQuery : { insert: edgeInsert },
      ),
    };
    mocks.createAdminClient.mockReturnValue(client);

    const result = await linkTopics({ sourceId: topicA, targetId: topicB });

    expect(result).toEqual({
      ok: false,
      error: "Both topics must belong to your graph.",
    });
    expect(edgeInsert).not.toHaveBeenCalled();
  });

  it("deletes a topic only with the user's id filter", async () => {
    const filters: [string, string][] = [];
    const query = {
      delete: vi.fn(() => query),
      eq: vi.fn((field: string, value: string) => {
        filters.push([field, value]);
        return query;
      }),
      select: vi.fn(() => query),
      maybeSingle: vi.fn(async () => ({ data: { id: topicA }, error: null })),
    };
    mocks.createAdminClient.mockReturnValue({ from: vi.fn(() => query) });

    expect(await deleteTopic(topicA)).toEqual({ ok: true });
    expect(filters).toContainEqual(["id", topicA]);
    expect(filters).toContainEqual(["user_id", user.id]);
  });

  it("removes a related edge using an owner filter", async () => {
    const filters: [string, string][] = [];
    const query = {
      delete: vi.fn(() => query),
      eq: vi.fn((field: string, value: string) => {
        filters.push([field, value]);
        return query;
      }),
      select: vi.fn(() => query),
      maybeSingle: vi.fn(async () => ({ data: { id: edgeId }, error: null })),
    };
    mocks.createAdminClient.mockReturnValue({ from: vi.fn(() => query) });

    expect(await unlinkTopics(edgeId)).toEqual({ ok: true });
    expect(filters).toContainEqual(["id", edgeId]);
    expect(filters).toContainEqual(["user_id", user.id]);
  });
});
