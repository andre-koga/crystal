"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import {
  assertEntitlement,
  EntitlementError,
} from "@/lib/billing/entitlements";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/dal";

async function createThread(topicId: string | null) {
  const user = await requireUser();
  try {
    await assertEntitlement(user.id, "thread.create");
  } catch (error) {
    if (error instanceof EntitlementError && error.status === 402) {
      redirect("/upgrade?limit=threads");
    }
    redirect("/upgrade?error=plan");
  }

  const supabase = await createClient();

  const { data: defaultKey, error: keyError } = await supabase
    .from("provider_keys")
    .select("id")
    .eq("user_id", user.id)
    .eq("is_default", true)
    .maybeSingle();

  if (keyError) redirect("/settings/api-keys?error=key-lookup");
  if (!defaultKey) redirect("/settings/api-keys?missing=1");

  let validatedTopicId: string | null = null;
  if (topicId) {
    const parsedTopicId = z.string().uuid().safeParse(topicId);
    if (!parsedTopicId.success) redirect("/");
    const { data: topic } = await supabase
      .from("topics")
      .select("id")
      .eq("id", parsedTopicId.data)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!topic) redirect("/");
    validatedTopicId = parsedTopicId.data;
  }

  const admin = createAdminClient();
  const { data: thread, error } = await admin
    .from("threads")
    .insert({
      user_id: user.id,
      topic_id: validatedTopicId,
      title: "New thread",
    })
    .select("id")
    .single();

  if (error || !thread) redirect("/");
  redirect(`/threads/${thread.id}`);
}

export async function createUnplacedThread() {
  await createThread(null);
}

export async function createThreadInTopic(topicId: string) {
  await createThread(topicId);
}
