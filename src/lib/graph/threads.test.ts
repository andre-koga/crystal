import { describe, expect, it } from "vitest";
import { threadsForTopic } from "./threads";
import type { GraphThread } from "./types";

const threads: GraphThread[] = [
  {
    id: "thread-a",
    topic_id: "topic-a",
    title: "Older topic thread",
    phase: "tutoring",
    updated_at: "2026-11-28T12:00:00.000Z",
  },
  {
    id: "thread-b",
    topic_id: null,
    title: "Scratch thread",
    phase: "awaiting_explanation",
    updated_at: "2026-11-30T12:00:00.000Z",
  },
  {
    id: "thread-c",
    topic_id: "topic-a",
    title: "Newer topic thread",
    phase: "awaiting_explanation",
    updated_at: "2026-11-29T12:00:00.000Z",
  },
];

describe("threadsForTopic", () => {
  it("returns only the selected topic's threads, newest first", () => {
    expect(
      threadsForTopic(threads, "topic-a").map((thread) => thread.id),
    ).toEqual(["thread-c", "thread-a"]);
  });

  it("shows only unplaced threads on the virtual root", () => {
    expect(threadsForTopic(threads, null).map((thread) => thread.id)).toEqual([
      "thread-b",
    ]);
  });
});
