"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  assertEntitlement,
  EntitlementError,
} from "@/lib/billing/entitlements";
import { requireUser } from "@/lib/auth/dal";
import { createAdminClient } from "@/lib/supabase/admin";

const topicIdSchema = z.string().uuid();
const topicTitleSchema = z.string().trim().min(1).max(120);

export type GraphActionResult = { ok: true } | { ok: false; error: string };

export async function createTopic(input: {
  title: string;
  parentId: string | null;
}): Promise<GraphActionResult> {
  const parsedTitle = topicTitleSchema.safeParse(input?.title);
  const parsedParent =
    input?.parentId === null ? null : topicIdSchema.safeParse(input?.parentId);
  if (!parsedTitle.success || (parsedParent && !parsedParent.success)) {
    return {
      ok: false,
      error: "Enter a topic name and choose a valid parent.",
    };
  }

  const user = await requireUser();
  try {
    await assertEntitlement(user.id, "topic.create");
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof EntitlementError
          ? error.message
          : "Could not verify your plan. Please try again.",
    };
  }

  const admin = createAdminClient();
  const parentId = parsedParent === null ? null : parsedParent.data;

  if (parentId) {
    const { data: parent, error } = await admin
      .from("topics")
      .select("id")
      .eq("id", parentId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (error || !parent) {
      return { ok: false, error: "The parent topic was not found." };
    }
  }

  const { error } = await admin.from("topics").insert({
    user_id: user.id,
    title: parsedTitle.data,
    parent_id: parentId,
  });
  if (error) return { ok: false, error: "Could not create this topic." };

  revalidatePath("/");
  return { ok: true };
}

export async function renameTopic(input: {
  topicId: string;
  title: string;
}): Promise<GraphActionResult> {
  const parsedId = topicIdSchema.safeParse(input?.topicId);
  const parsedTitle = topicTitleSchema.safeParse(input?.title);
  if (!parsedId.success || !parsedTitle.success) {
    return { ok: false, error: "Enter a topic name of 1–120 characters." };
  }

  const user = await requireUser();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("topics")
    .update({ title: parsedTitle.data })
    .eq("id", parsedId.data)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return { ok: false, error: "Could not rename this topic." };
  }
  revalidatePath("/");
  return { ok: true };
}

export async function updateTopicSummary(input: {
  topicId: string;
  summary: string;
}): Promise<GraphActionResult> {
  const parsedId = topicIdSchema.safeParse(input?.topicId);
  const parsedSummary = z.string().trim().max(2000).safeParse(input?.summary);
  if (!parsedId.success || !parsedSummary.success) {
    return {
      ok: false,
      error: "Topic notes must be 2,000 characters or fewer.",
    };
  }

  const user = await requireUser();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("topics")
    .update({ summary: parsedSummary.data })
    .eq("id", parsedId.data)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return { ok: false, error: "Could not save this topic summary." };
  }
  revalidatePath("/");
  return { ok: true };
}

export async function saveTopicPosition(input: {
  topicId: string;
  x: number;
  y: number;
}): Promise<GraphActionResult> {
  const parsedId = topicIdSchema.safeParse(input?.topicId);
  if (
    !parsedId.success ||
    !Number.isFinite(input?.x) ||
    !Number.isFinite(input?.y) ||
    Math.abs(input.x) > 100_000 ||
    Math.abs(input.y) > 100_000
  ) {
    return { ok: false, error: "Could not save this topic position." };
  }

  const user = await requireUser();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("topics")
    .update({ pos_x: input.x, pos_y: input.y })
    .eq("id", parsedId.data)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return { ok: false, error: "Could not save this topic position." };
  }
  return { ok: true };
}

export async function deleteTopic(topicId: string): Promise<GraphActionResult> {
  const parsedId = topicIdSchema.safeParse(topicId);
  if (!parsedId.success) {
    return { ok: false, error: "Choose a valid topic." };
  }

  const user = await requireUser();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("topics")
    .delete()
    .eq("id", parsedId.data)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return { ok: false, error: "Could not delete this topic." };
  }
  revalidatePath("/");
  return { ok: true };
}

export async function linkTopics(input: {
  sourceId: string;
  targetId: string;
}): Promise<GraphActionResult> {
  const source = topicIdSchema.safeParse(input?.sourceId);
  const target = topicIdSchema.safeParse(input?.targetId);
  if (!source.success || !target.success || source.data === target.data) {
    return { ok: false, error: "Choose two different topics to connect." };
  }

  const user = await requireUser();
  const admin = createAdminClient();
  const { data: ownedTopics, error: ownershipError } = await admin
    .from("topics")
    .select("id")
    .eq("user_id", user.id)
    .in("id", [source.data, target.data]);
  if (ownershipError || ownedTopics?.length !== 2) {
    return { ok: false, error: "Both topics must belong to your graph." };
  }

  const { error } = await admin.from("topic_edges").insert({
    user_id: user.id,
    source_topic_id: source.data,
    target_topic_id: target.data,
  });
  if (error?.code === "23505") {
    return { ok: false, error: "These topics are already connected." };
  }
  if (error) return { ok: false, error: "Could not connect these topics." };

  revalidatePath("/");
  return { ok: true };
}

export async function unlinkTopics(edgeId: string): Promise<GraphActionResult> {
  const parsedId = topicIdSchema.safeParse(edgeId);
  if (!parsedId.success) {
    return { ok: false, error: "Choose a valid topic link." };
  }

  const user = await requireUser();
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("topic_edges")
    .delete()
    .eq("id", parsedId.data)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return { ok: false, error: "Could not remove this topic link." };
  }
  revalidatePath("/");
  return { ok: true };
}
