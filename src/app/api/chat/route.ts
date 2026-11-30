import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type ModelMessage,
  type UIMessage,
} from "ai";
import { getAuthenticatedUser } from "@/lib/auth/dal";
import {
  assertEntitlement,
  EntitlementError,
} from "@/lib/billing/entitlements";
import {
  ProviderKeyNotFoundError,
  ProviderKeyUnreadableError,
  loadLanguageModelForUser,
} from "@/lib/ai/models";
import { chatRequestSchema, validateUserMessage } from "@/lib/chat/validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { reportServerError } from "@/lib/observability/safe-server-log";
import { providerSchema } from "@/lib/providers/provider-schema";
import { TEACHER_INSTRUCTIONS } from "@/lib/teacher/prompt";

export const maxDuration = 60;

const MAX_CONTEXT_MESSAGES = 40;
const MAX_REQUEST_BYTES = 64 * 1024;
const SAFE_STREAM_ERROR =
  "The tutor could not finish that response. Check your key and model in Settings, then try again.";

type StoredMessage = {
  id: string;
  role: string;
  content: string;
  kind: string;
  created_at: string;
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

function isSameOrigin(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

async function readJson(request: NextRequest) {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_REQUEST_BYTES) return { tooLarge: true as const };
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_REQUEST_BYTES) {
    return { tooLarge: true as const };
  }
  try {
    return { tooLarge: false as const, value: JSON.parse(raw) as unknown };
  } catch {
    return { tooLarge: false as const, value: null };
  }
}

function storedTextToUIMessage(message: StoredMessage): UIMessage | null {
  if (message.role !== "user" && message.role !== "assistant") return null;
  return {
    id: message.id,
    role: message.role,
    parts: [{ type: "text", text: message.content }],
    metadata: { kind: message.kind, createdAt: message.created_at },
  };
}

function storedTextToModelMessage(message: StoredMessage): ModelMessage | null {
  if (message.role !== "user" && message.role !== "assistant") return null;
  return { role: message.role, content: message.content };
}

function getText(message: UIMessage) {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return json({ error: "Invalid request origin." }, 403);
  }

  const user = await getAuthenticatedUser();
  if (!user) return json({ error: "Sign in to continue." }, 401);

  const body = await readJson(request);
  if (body.tooLarge) return json({ error: "Request is too large." }, 413);
  const parsed = chatRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return json({ error: "Send a valid thread and message." }, 400);
  }

  const supabase = await createClient();
  const { data: thread, error: threadError } = await supabase
    .from("threads")
    .select("id,phase,provider,model")
    .eq("id", parsed.data.threadId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (threadError) {
    reportServerError("chat.storage_read_failed");
    return json({ error: "Could not load this thread." }, 500);
  }
  if (!thread) return json({ error: "Thread not found." }, 404);

  const { data: storedMessages, error: messagesError } = await supabase
    .from("messages")
    .select("id,role,content,kind,created_at")
    .eq("thread_id", thread.id)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (messagesError) {
    reportServerError("chat.storage_read_failed");
    return json({ error: "Could not load this thread's history." }, 500);
  }

  const history = (storedMessages ?? []) as StoredMessage[];
  const hasExplanation = history.some(
    (message) => message.role === "user" && message.kind === "explanation",
  );
  const validated = validateUserMessage(parsed.data.text, hasExplanation);
  if (!validated.ok) return json({ error: validated.error }, 400);

  try {
    await assertEntitlement(user.id, "message.create");
  } catch (error) {
    if (error instanceof EntitlementError) {
      if (error.status === 503) {
        reportServerError("chat.entitlement_check_failed");
      }
      return json({ error: error.message }, error.status);
    }
    reportServerError("chat.entitlement_check_failed");
    return json(
      { error: "Could not verify your plan. Please try again." },
      503,
    );
  }

  const pinnedProvider = thread.provider
    ? providerSchema.safeParse(thread.provider)
    : null;
  if (pinnedProvider && !pinnedProvider.success) {
    return json({ error: "This thread has an invalid provider setting." }, 500);
  }

  let providerModel: Awaited<ReturnType<typeof loadLanguageModelForUser>>;
  try {
    providerModel = await loadLanguageModelForUser(
      user.id,
      pinnedProvider?.success ? pinnedProvider.data : null,
      thread.model,
    );
  } catch (error) {
    if (error instanceof ProviderKeyNotFoundError) {
      return json({ error: error.message }, 409);
    }
    if (error instanceof ProviderKeyUnreadableError) {
      reportServerError("chat.provider_setup_failed");
      return json({ error: error.message }, 503);
    }
    reportServerError("chat.provider_setup_failed");
    return json(
      {
        error:
          "Could not set up the AI provider. Check Settings and try again.",
      },
      503,
    );
  }

  const admin = createAdminClient();
  const userMessageId = randomUUID();
  const { error: insertError } = await admin.from("messages").insert({
    id: userMessageId,
    thread_id: thread.id,
    user_id: user.id,
    role: "user",
    content: validated.text,
    kind: validated.kind,
  });
  if (insertError) {
    reportServerError("chat.persistence_failed");
    return json(
      { error: "Could not save your message. Please try again." },
      500,
    );
  }

  const { error: threadUpdateError } = await admin
    .from("threads")
    .update({
      phase: "tutoring",
      provider: providerModel.provider,
      model: providerModel.modelId,
    })
    .eq("id", thread.id)
    .eq("user_id", user.id);
  if (threadUpdateError) {
    await admin
      .from("messages")
      .delete()
      .eq("id", userMessageId)
      .eq("thread_id", thread.id)
      .eq("user_id", user.id);
    reportServerError("chat.persistence_failed");
    return json(
      { error: "Could not update this thread. Please try again." },
      500,
    );
  }

  const recentHistory = history.slice(-MAX_CONTEXT_MESSAGES);
  const firstExplanation = history.find(
    (message) => message.role === "user" && message.kind === "explanation",
  );
  const modelHistory =
    firstExplanation &&
    !recentHistory.some((message) => message.id === firstExplanation.id)
      ? [firstExplanation, ...recentHistory]
      : recentHistory;
  const previousMessages = modelHistory
    .map(storedTextToModelMessage)
    .filter((message): message is ModelMessage => message !== null);
  const modelMessages: ModelMessage[] = [
    ...previousMessages,
    { role: "user", content: validated.text },
  ];
  const originalMessages = [
    ...history
      .map(storedTextToUIMessage)
      .filter((message): message is UIMessage => message !== null),
    {
      id: userMessageId,
      role: "user" as const,
      parts: [{ type: "text" as const, text: validated.text }],
      metadata: { kind: validated.kind, createdAt: new Date().toISOString() },
    },
  ];

  try {
    const result = streamText({
      model: providerModel.model,
      instructions: TEACHER_INSTRUCTIONS,
      messages: modelMessages,
      maxOutputTokens: 512,
      maxRetries: 0,
      abortSignal: request.signal,
      onError: () => reportServerError("chat.stream_start_failed"),
    });

    const stream = toUIMessageStream({
      stream: result.stream,
      originalMessages,
      onError: () => SAFE_STREAM_ERROR,
      onEnd: async ({ responseMessage, isAborted, isCancelled, outcome }) => {
        if (isAborted || isCancelled || outcome.status !== "completed") return;
        const content = getText(responseMessage).trim();
        if (!content) return;

        // Do not let a database error leak into the streamed assistant response.
        const { error: assistantMessageError } = await admin
          .from("messages")
          .insert({
            thread_id: thread.id,
            user_id: user.id,
            role: "assistant",
            content,
            kind: "reply",
          });
        if (assistantMessageError) {
          reportServerError("chat.assistant_message_persist_failed");
        }
      },
    });

    return createUIMessageStreamResponse({
      stream,
      headers: { "Cache-Control": "no-cache, no-transform" },
    });
  } catch {
    reportServerError("chat.stream_start_failed");
    return json(
      {
        error:
          "The tutor could not start a response. Check your key and model in Settings.",
      },
      503,
    );
  }
}
