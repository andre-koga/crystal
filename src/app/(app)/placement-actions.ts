"use server";

import { generateObject } from "ai";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { loadLanguageModelForUser } from "@/lib/ai/models";
import { requireUser } from "@/lib/auth/dal";
import {
  placementDecisionSchema,
  placementIdsBelongToUser,
} from "@/lib/placement/decision";
import { PLACEMENT_INSTRUCTIONS } from "@/lib/placement/instructions";
import { providerSchema } from "@/lib/providers/provider-schema";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

const idSchema = z.string().uuid();

export type PlacementActionResult =
  | {
      ok: true;
      status: "placed";
      eventId: string;
      action: "created_topic" | "attached_to_topic";
      topicId: string;
      topicTitle: string;
    }
  | {
      ok: true;
      status: "already_placed";
      eventId?: string;
      topicId?: string | null;
      topicTitle?: string | null;
    }
  | { ok: true; status: "undone" }
  | { ok: false; error: string };

function failedPlacement() {
  return {
    ok: false as const,
    error:
      "Could not place this thread automatically. It is still saved under YOU.",
  };
}

export async function autoPlaceThread(
  threadId: string,
): Promise<PlacementActionResult> {
  const parsedThreadId = idSchema.safeParse(threadId);
  if (!parsedThreadId.success) return failedPlacement();

  const user = await requireUser();
  const supabase = await createClient();
  const { data: thread, error: threadError } = await supabase
    .from("threads")
    .select("id,topic_id,provider,model")
    .eq("id", parsedThreadId.data)
    .eq("user_id", user.id)
    .maybeSingle();
  if (threadError || !thread) return failedPlacement();
  if (thread.topic_id) {
    return { ok: true, status: "already_placed", topicId: thread.topic_id };
  }

  const { data: existingEvent, error: eventError } = await supabase
    .from("placement_events")
    .select("id,topic_id,undone_at")
    .eq("thread_id", thread.id)
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (eventError) return failedPlacement();
  if (existingEvent) {
    if (existingEvent.undone_at) return { ok: true, status: "undone" };
    const { data: existingTopic } = existingEvent.topic_id
      ? await supabase
          .from("topics")
          .select("title")
          .eq("id", existingEvent.topic_id)
          .eq("user_id", user.id)
          .maybeSingle()
      : { data: null };
    return {
      ok: true,
      status: "already_placed",
      eventId: existingEvent.id,
      topicId: existingEvent.topic_id,
      topicTitle: existingTopic?.title ?? null,
    };
  }

  const { data: explanation, error: explanationError } = await supabase
    .from("messages")
    .select("content")
    .eq("thread_id", thread.id)
    .eq("user_id", user.id)
    .eq("role", "user")
    .eq("kind", "explanation")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (explanationError || !explanation) return failedPlacement();

  const { data: topics, error: topicsError } = await supabase
    .from("topics")
    .select("id,title,parent_id")
    .eq("user_id", user.id)
    .order("title", { ascending: true })
    .limit(100);
  if (topicsError) return failedPlacement();
  const availableTopics = topics ?? [];
  const ownedTopicIds = new Set(availableTopics.map((topic) => topic.id));

  const pinnedProvider = thread.provider
    ? providerSchema.safeParse(thread.provider)
    : null;
  if (pinnedProvider && !pinnedProvider.success) return failedPlacement();

  let providerModel: Awaited<ReturnType<typeof loadLanguageModelForUser>>;
  try {
    providerModel = await loadLanguageModelForUser(
      user.id,
      pinnedProvider?.success ? pinnedProvider.data : null,
      thread.model,
    );
  } catch {
    return failedPlacement();
  }

  let decision: z.infer<typeof placementDecisionSchema>;
  try {
    const generated = await generateObject({
      model: providerModel.model,
      instructions: PLACEMENT_INSTRUCTIONS,
      schema: placementDecisionSchema,
      prompt: JSON.stringify({
        learnerExplanation: explanation.content.slice(0, 4000),
        existingTopics: availableTopics.map((topic) => ({
          id: topic.id,
          title: topic.title.slice(0, 120),
          parent_id: topic.parent_id,
        })),
      }),
      maxOutputTokens: 400,
      maxRetries: 0,
    });
    const parsedDecision = placementDecisionSchema.safeParse(generated.object);
    if (!parsedDecision.success) return failedPlacement();
    decision = parsedDecision.data;
  } catch {
    return failedPlacement();
  }

  if (!placementIdsBelongToUser(decision, ownedTopicIds)) {
    return failedPlacement();
  }

  const rpcDecision: Json = JSON.parse(JSON.stringify(decision));
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("apply_thread_placement", {
    p_user_id: user.id,
    p_thread_id: thread.id,
    p_decision: rpcDecision,
  });
  const placement = data?.[0];
  if (error || !placement) return failedPlacement();

  if (
    placement.action !== "created_topic" &&
    placement.action !== "attached_to_topic"
  ) {
    return failedPlacement();
  }

  revalidatePath("/");
  revalidatePath(`/threads/${thread.id}`);
  return {
    ok: true,
    status: "placed",
    eventId: placement.event_id,
    action: placement.action,
    topicId: placement.topic_id,
    topicTitle: placement.title,
  };
}

export async function undoThreadPlacement(
  eventId: string,
): Promise<{ ok: true; threadId: string } | { ok: false; error: string }> {
  const parsedEventId = idSchema.safeParse(eventId);
  if (!parsedEventId.success) {
    return { ok: false, error: "This placement can no longer be undone." };
  }

  const user = await requireUser();
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("undo_thread_placement", {
    p_user_id: user.id,
    p_event_id: parsedEventId.data,
  });
  if (error || !data) {
    return {
      ok: false,
      error: "This placement changed, so it could not be undone safely.",
    };
  }

  revalidatePath("/");
  revalidatePath(`/threads/${data}`);
  return { ok: true, threadId: data };
}

export async function moveThreadPlacement(input: {
  eventId: string;
  topicId: string | null;
}): Promise<{ ok: true; threadId: string } | { ok: false; error: string }> {
  const eventId = idSchema.safeParse(input?.eventId);
  const topicId =
    input?.topicId === null ? null : idSchema.safeParse(input?.topicId);
  if (!eventId.success || (topicId && !topicId.success)) {
    return { ok: false, error: "Choose a valid topic." };
  }

  const user = await requireUser();
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("move_thread_placement", {
    p_user_id: user.id,
    p_event_id: eventId.data,
    p_topic_id: topicId === null ? null : topicId.data,
  });
  if (error || !data) {
    return { ok: false, error: "Could not move this thread to that topic." };
  }

  revalidatePath("/");
  revalidatePath(`/threads/${data}`);
  return { ok: true, threadId: data };
}
