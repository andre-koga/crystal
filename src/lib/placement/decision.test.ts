import { describe, expect, it } from "vitest";
import { placementDecisionSchema, placementIdsBelongToUser } from "./decision";

const topicA = "aaaaaaaa-0000-4000-8000-000000000010";
const topicB = "bbbbbbbb-0000-4000-8000-000000000020";
const outsider = "cccccccc-0000-4000-8000-000000000030";

describe("AI placement output validation", () => {
  it("accepts attaching to an owned topic", () => {
    const result = placementDecisionSchema.safeParse({
      action: "attach",
      topic_id: topicA,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(placementIdsBelongToUser(result.data, new Set([topicA]))).toBe(
        true,
      );
    }
  });

  it("accepts creating a topic with an owned parent and related topics", () => {
    const result = placementDecisionSchema.safeParse({
      action: "create",
      title: "Cellular respiration",
      summary: "How cells release usable energy from glucose.",
      parent_id: topicA,
      related_topic_ids: [topicB],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(
        placementIdsBelongToUser(result.data, new Set([topicA, topicB])),
      ).toBe(true);
    }
  });

  it("rejects non-owned attach, parent and related IDs", () => {
    const attach = placementDecisionSchema.parse({
      action: "attach",
      topic_id: outsider,
    });
    const create = placementDecisionSchema.parse({
      action: "create",
      title: "A new topic",
      parent_id: outsider,
      related_topic_ids: [],
    });
    const linked = placementDecisionSchema.parse({
      action: "create",
      title: "Another topic",
      parent_id: null,
      related_topic_ids: [topicA, outsider],
    });

    expect(placementIdsBelongToUser(attach, new Set([topicA]))).toBe(false);
    expect(placementIdsBelongToUser(create, new Set([topicA]))).toBe(false);
    expect(placementIdsBelongToUser(linked, new Set([topicA]))).toBe(false);
  });

  it("rejects duplicate links, unknown output fields and oversized titles", () => {
    expect(
      placementDecisionSchema.safeParse({
        action: "create",
        title: "A topic",
        parent_id: null,
        related_topic_ids: [topicA, topicA],
      }).success,
    ).toBe(false);
    expect(
      placementDecisionSchema.safeParse({
        action: "attach",
        topic_id: topicA,
        user_id: "someone else",
      }).success,
    ).toBe(false);
    expect(
      placementDecisionSchema.safeParse({
        action: "create",
        title: "t".repeat(121),
        parent_id: null,
        related_topic_ids: [],
      }).success,
    ).toBe(false);
  });
});
