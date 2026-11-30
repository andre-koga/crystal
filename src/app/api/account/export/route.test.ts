import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/lib/auth/dal", () => ({
  getAuthenticatedUser: mocks.getAuthenticatedUser,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

const user = { id: "user-1", email: "learner@example.com" };
const sampleData = {
  profiles: {
    data: { display_name: "Learner", created_at: "2026-11-30T12:00:00Z" },
    error: null,
  },
  topics: { data: [{ id: "topic-1", title: "Physics" }], error: null },
  topic_edges: { data: [{ id: "edge-1" }], error: null },
  threads: { data: [{ id: "thread-1", title: "Optics" }], error: null },
  messages: {
    data: [{ id: "message-1", content: "Explain refraction." }],
    error: null,
  },
  placement_events: { data: [{ id: "placement-1" }], error: null },
};

type QueryResult = { data: unknown; error: Error | null };

function makeClient(data: Record<string, QueryResult> = sampleData) {
  const filters: Array<[string, string, string]> = [];
  const tables: string[] = [];
  const client = {
    from: vi.fn((table: string) => {
      tables.push(table);
      const query = {
        select: vi.fn(() => query),
        eq: vi.fn((column: string, value: string) => {
          filters.push([table, column, value]);
          return query;
        }),
        order: vi.fn(async () => data[table]),
        maybeSingle: vi.fn(async () => data.profiles),
      };
      return query;
    }),
  };
  return { client, filters, tables };
}

describe("account data export API", () => {
  beforeEach(() => {
    mocks.getAuthenticatedUser.mockResolvedValue(user);
  });

  afterEach(() => vi.resetAllMocks());

  it("exports only the signed-in user's profile, graph, threads and messages", async () => {
    const db = makeClient();
    mocks.createClient.mockResolvedValue(db.client);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(response.headers.get("content-disposition")).toContain(
      'attachment; filename="crystal-data-export.json"',
    );
    expect(body).toMatchObject({
      schemaVersion: 1,
      account: { id: user.id, email: user.email },
      profile: sampleData.profiles.data,
      topics: sampleData.topics.data,
      topicEdges: sampleData.topic_edges.data,
      threads: sampleData.threads.data,
      messages: sampleData.messages.data,
      placementEvents: sampleData.placement_events.data,
    });
    expect(db.tables).not.toContain("provider_keys");
    expect(JSON.stringify(body)).not.toContain("encrypted_key");
    expect(JSON.stringify(body)).not.toContain("ciphertext");
    expect(db.filters).toEqual(
      expect.arrayContaining([
        ["profiles", "id", user.id],
        ["topics", "user_id", user.id],
        ["topic_edges", "user_id", user.id],
        ["threads", "user_id", user.id],
        ["messages", "user_id", user.id],
        ["placement_events", "user_id", user.id],
      ]),
    );
  });

  it("requires authentication before querying personal data", async () => {
    mocks.getAuthenticatedUser.mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(401);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("does not return a partial export or database details on query failure", async () => {
    const failedData = {
      ...sampleData,
      messages: { data: null, error: new Error("private database details") },
    };
    mocks.createClient.mockResolvedValue(makeClient(failedData).client);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body).toEqual({ error: "Could not prepare your data export." });
    expect(JSON.stringify(body)).not.toContain("private database details");
  });
});
