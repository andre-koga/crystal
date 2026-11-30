import { Suspense } from "react";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { KnowledgeGraph } from "./knowledge-graph";
import type { GraphRelation, GraphThread, GraphTopic } from "@/lib/graph/types";

async function GraphHome() {
  const user = await requireUser();
  const supabase = await createClient();
  const [topicResult, edgeResult, threadResult] = await Promise.all([
    supabase
      .from("topics")
      .select(
        "id,user_id,parent_id,title,summary,pos_x,pos_y,created_by,created_at,updated_at",
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("topic_edges")
      .select("id,user_id,source_topic_id,target_topic_id,label,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
    supabase
      .from("threads")
      .select("id,topic_id,title,phase,updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false }),
  ]);

  if (topicResult.error || edgeResult.error || threadResult.error) {
    return (
      <main className="flex flex-1 items-center justify-center p-8">
        <p className="text-destructive text-sm" role="alert">
          Could not load your learning graph. Refresh the page and try again.
        </p>
      </main>
    );
  }

  const topics = (topicResult.data ?? []) as GraphTopic[];
  const relations = (edgeResult.data ?? []) as GraphRelation[];
  const threads = (threadResult.data ?? []) as GraphThread[];
  const graphKey = [
    ...topics.map(
      (topic) =>
        `${topic.id}:${topic.parent_id ?? ""}:${topic.updated_at}:${topic.pos_x}:${topic.pos_y}`,
    ),
    ...relations.map(
      (relation) =>
        `edge:${relation.id}:${relation.source_topic_id}:${relation.target_topic_id}:${relation.label ?? ""}`,
    ),
  ].join("|");

  return (
    <KnowledgeGraph
      key={graphKey}
      topics={topics}
      relations={relations}
      threads={threads}
      userEmail={user.email ?? ""}
    />
  );
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <main className="flex flex-1 items-center justify-center p-8">
          <p className="text-muted-foreground text-sm">Loading your graph…</p>
        </main>
      }
    >
      <GraphHome />
    </Suspense>
  );
}
