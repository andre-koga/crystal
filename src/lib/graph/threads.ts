import type { GraphThread } from "./types";

export function threadsForTopic(
  threads: GraphThread[],
  topicId: string | null,
) {
  return threads
    .filter((thread) => thread.topic_id === topicId)
    .sort((left, right) => right.updated_at.localeCompare(left.updated_at));
}
