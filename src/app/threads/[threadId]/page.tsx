import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { UIMessage } from "ai";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { ChatThread } from "./chat-thread";

type Props = { params: Promise<{ threadId: string }> };

export const metadata = { title: "Tutoring thread · Crystal" };

async function ThreadContent({ params }: Props) {
  const { threadId } = await params;
  const user = await requireUser();
  const supabase = await createClient();

  const { data: thread, error: threadError } = await supabase
    .from("threads")
    .select("id,title,topic_id,phase,provider,model")
    .eq("id", threadId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (threadError || !thread) notFound();

  let topicTitle: string | null = null;
  if (thread.topic_id) {
    const { data: topic } = await supabase
      .from("topics")
      .select("title")
      .eq("id", thread.topic_id)
      .eq("user_id", user.id)
      .maybeSingle();
    topicTitle = topic?.title ?? null;
  }

  const { data: storedMessages, error: messagesError } = await supabase
    .from("messages")
    .select("id,role,content,kind,created_at")
    .eq("thread_id", thread.id)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (messagesError) {
    return (
      <main className="mx-auto flex w-full max-w-4xl flex-1 items-center p-6">
        <p className="text-destructive" role="alert">
          Could not load this conversation. Please refresh and try again.
        </p>
      </main>
    );
  }

  const messages: UIMessage[] = (storedMessages ?? []).flatMap((message) => {
    if (message.role !== "user" && message.role !== "assistant") return [];
    return [
      {
        id: message.id,
        role: message.role as "user" | "assistant",
        parts: [{ type: "text" as const, text: message.content }],
        metadata: { kind: message.kind, createdAt: message.created_at },
      },
    ];
  });
  const hasExplanation = (storedMessages ?? []).some(
    (message) => message.role === "user" && message.kind === "explanation",
  );

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-5 sm:px-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs">
            {topicTitle ?? (thread.topic_id ? "Topic" : "Unplaced thread")} ·
            Socratic tutoring
          </p>
          <h1 className="truncate text-lg font-semibold">{thread.title}</h1>
        </div>
        <Link
          href="/"
          className="border-border bg-background hover:bg-muted inline-flex h-8 items-center rounded-lg border px-3 text-sm font-medium transition-colors"
        >
          Back to graph
        </Link>
      </div>
      <ChatThread
        threadId={thread.id}
        initialMessages={messages}
        hasExplanation={hasExplanation}
      />
    </main>
  );
}

export default function ThreadPage(props: Props) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex w-full max-w-4xl flex-1 items-center p-6">
          <p className="text-muted-foreground text-sm">Loading thread…</p>
        </main>
      }
    >
      <ThreadContent params={props.params} />
    </Suspense>
  );
}
