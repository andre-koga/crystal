"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/dal";

async function createThread(topicId: string | null) {
  const user = await requireUser();
  const supabase = await createClient();

  const { data: defaultKey, error: keyError } = await supabase
    .from("provider_keys")
    .select("id")
    .eq("user_id", user.id)
    .eq("is_default", true)
    .maybeSingle();

  if (keyError || !defaultKey) redirect("/settings/api-keys?missing=1");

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
  }

  const { data: thread, error } = await supabase
    .from("threads")
    .insert({ topic_id: topicId, title: "New thread" })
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
