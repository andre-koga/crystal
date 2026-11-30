import { z } from "zod";

const topicIdSchema = z.string().uuid();

export const placementDecisionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("attach"),
      topic_id: topicIdSchema,
    })
    .strict(),
  z
    .object({
      action: z.literal("create"),
      title: z.string().trim().min(1).max(120),
      summary: z.string().trim().max(2000).optional().default(""),
      parent_id: topicIdSchema.nullable(),
      related_topic_ids: z
        .array(topicIdSchema)
        .max(5)
        .refine((ids) => new Set(ids).size === ids.length),
    })
    .strict(),
]);

export type PlacementDecision = z.infer<typeof placementDecisionSchema>;

export function placementIdsBelongToUser(
  decision: PlacementDecision,
  ownedTopicIds: ReadonlySet<string>,
) {
  if (decision.action === "attach") {
    return ownedTopicIds.has(decision.topic_id);
  }

  return (
    (decision.parent_id === null || ownedTopicIds.has(decision.parent_id)) &&
    decision.related_topic_ids.every((id) => ownedTopicIds.has(id))
  );
}
