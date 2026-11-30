import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/dal";
import { reportServerError } from "@/lib/observability/safe-server-log";
import { createClient } from "@/lib/supabase/server";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Sign in to export your data." }, 401);

  try {
    const supabase = await createClient();
    const [profile, topics, edges, threads, messages, placements] =
      await Promise.all([
        supabase
          .from("profiles")
          .select("display_name,created_at")
          .eq("id", user.id)
          .maybeSingle(),
        supabase
          .from("topics")
          .select(
            "id,parent_id,title,summary,pos_x,pos_y,created_by,created_at,updated_at",
          )
          .eq("user_id", user.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("topic_edges")
          .select("id,source_topic_id,target_topic_id,label,created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("threads")
          .select(
            "id,topic_id,title,phase,provider,model,created_at,updated_at",
          )
          .eq("user_id", user.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("messages")
          .select("id,thread_id,role,content,kind,created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("placement_events")
          .select(
            "id,thread_id,action,topic_id,previous_state,undone_at,created_at",
          )
          .eq("user_id", user.id)
          .order("created_at", { ascending: true }),
      ]);

    if (
      profile.error ||
      topics.error ||
      edges.error ||
      threads.error ||
      messages.error ||
      placements.error
    ) {
      reportServerError("account.export_failed");
      return json({ error: "Could not prepare your data export." }, 503);
    }

    const exportData = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      account: { id: user.id, email: user.email ?? null },
      profile: profile.data,
      topics: topics.data ?? [],
      topicEdges: edges.data ?? [],
      threads: threads.data ?? [],
      messages: messages.data ?? [],
      placementEvents: placements.data ?? [],
    };

    return new Response(JSON.stringify(exportData, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition":
          'attachment; filename="crystal-data-export.json"',
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch {
    reportServerError("account.export_failed");
    return json({ error: "Could not prepare your data export." }, 503);
  }
}
