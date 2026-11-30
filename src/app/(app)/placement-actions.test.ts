import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  autoPlaceThread,
  moveThreadPlacement,
  undoThreadPlacement,
} from "./placement-actions";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  createClient: vi.fn(),
  createAdminClient: vi.fn(),
  loadLanguageModelForUser: vi.fn(),
  generateObject: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/auth/dal", () => ({
  requireUser: mocks.requireUser,
}));
vi.mock("@/lib/ai/models", () => ({
  loadLanguageModelForUser: mocks.loadLanguageModelForUser,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));
vi.mock("@/lib/placement/instructions", () => ({
  PLACEMENT_INSTRUCTIONS: "fixed placement instructions",
}));
vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));
vi.mock("ai", () => ({
  generateObject: mocks.generateObject,
}));

const userId = "aaaaaaaa-0000-4000-8000-000000000001";
const threadId = "aaaaaaaa-0000-4000-8000-000000000002";
const topicA = "bbbbbbbb-0000-4000-8000-000000000003";
const topicB = "bbbbbbbb-0000-4000-8000-000000000004";
const eventId = "cccccccc-0000-4000-8000-000000000005";
const explanation =
  "I think this topic works because " + "the ideas connect. ".repeat(10);

function makeUserClient(options?: {
  thread?: Record<string, unknown> | null;
  event?: Record<string, unknown> | null;
  explanation?: { content: string } | null;
  topics?: { id: string; title: string; parent_id: string | null }[];
}) {
  const thread = options?.thread ?? {
    id: threadId,
    topic_id: null,
    provider: "openai",
    model: "gpt-4.1-mini",
  };
  const event = options?.event ?? null;
  const explanationRow = options?.explanation ?? { content: explanation };
  const topics = options?.topics ?? [
    { id: topicA, title: "Physics", parent_id: null },
    { id: topicB, title: "Energy", parent_id: topicA },
  ];

  const threadQuery = {
    select: vi.fn(() => threadQuery),
    eq: vi.fn(() => threadQuery),
    maybeSingle: vi.fn(async () => ({ data: thread, error: null })),
  };
  const eventQuery = {
    select: vi.fn(() => eventQuery),
    eq: vi.fn(() => eventQuery),
    order: vi.fn(() => eventQuery),
    limit: vi.fn(() => eventQuery),
    maybeSingle: vi.fn(async () => ({ data: event, error: null })),
  };
  const messageQuery = {
    select: vi.fn(() => messageQuery),
    eq: vi.fn(() => messageQuery),
    order: vi.fn(() => messageQuery),
    limit: vi.fn(() => messageQuery),
    maybeSingle: vi.fn(async () => ({ data: explanationRow, error: null })),
  };
  const topicQuery = {
    select: vi.fn(() => topicQuery),
    eq: vi.fn(() => topicQuery),
    order: vi.fn(() => topicQuery),
    maybeSingle: vi.fn(async () => ({
      data: { title: "Physics" },
      error: null,
    })),
    limit: vi.fn(async () => ({ data: topics, error: null })),
  };
  const client = {
    from: vi.fn((table: string) => {
      if (table === "threads") return threadQuery;
      if (table === "placement_events") return eventQuery;
      if (table === "messages") return messageQuery;
      return topicQuery;
    }),
  };
  return { client, threadQuery, eventQuery, messageQuery, topicQuery };
}

describe("automatic thread placement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue({ id: userId });
    mocks.loadLanguageModelForUser.mockResolvedValue({
      provider: "openai",
      modelId: "gpt-4.1-mini",
      model: { modelId: "gpt-4.1-mini" },
    });
    mocks.generateObject.mockResolvedValue({
      object: { action: "attach", topic_id: topicA },
    });
    mocks.createAdminClient.mockReturnValue({
      rpc: vi.fn((name: string, args: unknown) => {
        void name;
        void args;
        return Promise.resolve({
          data: [
            {
              event_id: eventId,
              action: "attached_to_topic",
              topic_id: topicA,
              title: "Physics",
            },
          ],
          error: null,
        });
      }),
    });
  });

  it("chooses an existing topic with the user's pinned BYOK model", async () => {
    const db = makeUserClient();
    mocks.createClient.mockResolvedValue(db.client);

    const result = await autoPlaceThread(threadId);

    expect(result).toEqual({
      ok: true,
      status: "placed",
      eventId,
      action: "attached_to_topic",
      topicId: topicA,
      topicTitle: "Physics",
    });
    expect(mocks.loadLanguageModelForUser).toHaveBeenCalledWith(
      userId,
      "openai",
      "gpt-4.1-mini",
    );
    expect(mocks.generateObject).toHaveBeenCalledWith(
      expect.objectContaining({
        instructions: "fixed placement instructions",
        schema: expect.any(Object),
        maxRetries: 0,
      }),
    );
    expect(mocks.createAdminClient().rpc).toHaveBeenCalledWith(
      "apply_thread_placement",
      expect.objectContaining({
        p_user_id: userId,
        p_thread_id: threadId,
        p_decision: { action: "attach", topic_id: topicA },
      }),
    );
  });

  it("creates a child topic and related links when no topic fits", async () => {
    const db = makeUserClient();
    mocks.createClient.mockResolvedValue(db.client);
    mocks.generateObject.mockResolvedValue({
      object: {
        action: "create",
        title: "Thermodynamics",
        summary: "How energy moves and changes form.",
        parent_id: topicA,
        related_topic_ids: [topicB],
      },
    });
    const rpc = vi.fn(async () => ({
      data: [
        {
          event_id: eventId,
          action: "created_topic",
          topic_id: "dddddddd-0000-4000-8000-000000000006",
          title: "Thermodynamics",
        },
      ],
      error: null,
    }));
    mocks.createAdminClient.mockReturnValue({ rpc });

    const result = await autoPlaceThread(threadId);

    expect(result).toMatchObject({
      ok: true,
      status: "placed",
      action: "created_topic",
      topicTitle: "Thermodynamics",
    });
    expect(rpc).toHaveBeenCalledWith(
      "apply_thread_placement",
      expect.objectContaining({
        p_decision: {
          action: "create",
          title: "Thermodynamics",
          summary: "How energy moves and changes form.",
          parent_id: topicA,
          related_topic_ids: [topicB],
        },
      }),
    );
  });

  it("rejects a generated target ID outside the user's topic list", async () => {
    const db = makeUserClient();
    mocks.createClient.mockResolvedValue(db.client);
    mocks.generateObject.mockResolvedValue({
      object: {
        action: "create",
        title: "Unsafe suggestion",
        summary: "",
        parent_id: "eeeeeeee-0000-4000-8000-000000000007",
        related_topic_ids: [],
      },
    });
    const rpc = vi.fn();
    mocks.createAdminClient.mockReturnValue({ rpc });

    const result = await autoPlaceThread(threadId);

    expect(result).toMatchObject({ ok: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("does not call the model again for an existing or undone placement", async () => {
    const existing = makeUserClient({
      event: { id: eventId, topic_id: topicA, undone_at: null },
    });
    mocks.createClient.mockResolvedValue(existing.client);
    expect(await autoPlaceThread(threadId)).toMatchObject({
      ok: true,
      status: "already_placed",
      topicId: topicA,
    });
    expect(mocks.generateObject).not.toHaveBeenCalled();

    const undone = makeUserClient({
      event: { id: eventId, topic_id: null, undone_at: "2026-11-30T12:00:00Z" },
    });
    mocks.createClient.mockResolvedValue(undone.client);
    expect(await autoPlaceThread(threadId)).toEqual({
      ok: true,
      status: "undone",
    });
    expect(mocks.generateObject).not.toHaveBeenCalled();
  });

  it("undoes and moves only through owner-scoped service RPCs", async () => {
    const rpc = vi.fn((name: string) => {
      void name;
      return Promise.resolve({ data: threadId, error: null });
    });
    mocks.createAdminClient.mockReturnValue({ rpc });

    expect(await undoThreadPlacement(eventId)).toEqual({ ok: true, threadId });
    expect(rpc).toHaveBeenCalledWith("undo_thread_placement", {
      p_user_id: userId,
      p_event_id: eventId,
    });

    const newTopic = "eeeeeeee-0000-4000-8000-000000000007";
    expect(await moveThreadPlacement({ eventId, topicId: newTopic })).toEqual({
      ok: true,
      threadId,
    });
    expect(rpc).toHaveBeenLastCalledWith("move_thread_placement", {
      p_user_id: userId,
      p_event_id: eventId,
      p_topic_id: newTopic,
    });
  });
});
