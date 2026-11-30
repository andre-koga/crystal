"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { MIN_EXPLANATION_LENGTH } from "@/lib/teacher/rules";
import {
  autoPlaceThread,
  moveThreadPlacement,
  undoThreadPlacement,
} from "@/app/(app)/placement-actions";

type MoveTarget = { id: string; title: string };
type PlacementState = { eventId: string };

type ChatThreadProps = {
  threadId: string;
  topicId: string | null;
  topicTitle: string | null;
  moveTargets: MoveTarget[];
  initialMessages: UIMessage[];
  hasExplanation: boolean;
};

function textFromMessage(message: UIMessage) {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

export function ChatThread({
  threadId,
  topicId,
  topicTitle,
  moveTargets,
  initialMessages,
  hasExplanation: initialHasExplanation,
}: ChatThreadProps) {
  const [draft, setDraft] = useState("");
  const [hasExplanation, setHasExplanation] = useState(initialHasExplanation);
  const [placementTopic, setPlacementTopic] = useState<{
    id: string | null;
    title: string | null;
  } | null>(null);
  const currentTopicId = placementTopic === null ? topicId : placementTopic.id;
  const currentTopicTitle =
    placementTopic === null ? topicTitle : placementTopic.title;
  const [placement, setPlacement] = useState<PlacementState | null>(null);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [moveTargetId, setMoveTargetId] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const placementStarted = useRef(false);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages }) => {
          const latest = messages.at(-1);
          const text = latest ? textFromMessage(latest) : "";
          // Deliberately send only the latest text and thread id. The server
          // reloads authoritative history from Supabase and ignores client history.
          return { body: { threadId, text } };
        },
      }),
    [threadId],
  );

  const { messages, sendMessage, status, error, stop, clearError } = useChat({
    id: threadId,
    messages: initialMessages,
    transport,
    generateId: () => crypto.randomUUID(),
    onFinish: () => setHasExplanation(true),
  });

  const handleUndo = useCallback(async (target: PlacementState) => {
    try {
      const result = await undoThreadPlacement(target.eventId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setPlacementTopic({ id: null, title: null });
      setPlacement(null);
      setMoveDialogOpen(false);
      toast.success("Placement undone. This thread is back under YOU.");
    } catch {
      toast.error("Could not undo this placement safely.");
    }
  }, []);

  const handleMove = useCallback(async () => {
    if (!placement) return;
    const targetId = moveTargetId || null;
    try {
      const result = await moveThreadPlacement({
        eventId: placement.eventId,
        topicId: targetId,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const targetTitle =
        moveTargets.find((target) => target.id === targetId)?.title ?? null;
      setPlacementTopic({ id: targetId, title: targetTitle });
      setMoveDialogOpen(false);
      toast.success(
        targetTitle ? `Moved to ${targetTitle}.` : "Moved back under YOU.",
        {
          action: {
            label: "Undo placement",
            onClick: () => void handleUndo(placement),
          },
        },
      );
    } catch {
      toast.error("Could not move this thread.");
    }
  }, [handleUndo, moveTargetId, moveTargets, placement]);

  useEffect(() => {
    if (!hasExplanation || currentTopicId || placementStarted.current) return;
    placementStarted.current = true;
    const pendingToast = toast.loading("Finding a home for this thread…", {
      description: "Uses your saved model; provider charges may apply.",
    });

    void autoPlaceThread(threadId)
      .then((result) => {
        if (!result.ok) {
          toast.info(result.error, { id: pendingToast });
          return;
        }
        if (result.status === "undone") {
          toast.dismiss(pendingToast);
          return;
        }
        if (result.status === "already_placed") {
          toast.dismiss(pendingToast);
          if (result.topicId) {
            setPlacementTopic({
              id: result.topicId,
              title: result.topicTitle ?? null,
            });
          }
          return;
        }

        const placed: PlacementState = {
          eventId: result.eventId,
        };
        setPlacement(placed);
        setPlacementTopic({ id: result.topicId, title: result.topicTitle });
        toast.success(
          result.action === "created_topic"
            ? `Added ${result.topicTitle} to your graph.`
            : `Thread added to ${result.topicTitle}.`,
          {
            id: pendingToast,
            duration: 12_000,
            description:
              "The placement used your saved model; provider charges may apply.",
            action: {
              label: "Undo",
              onClick: () => void handleUndo(placed),
            },
            cancel: {
              label: "Move",
              onClick: () => {
                setMoveTargetId("");
                setMoveDialogOpen(true);
              },
            },
          },
        );
      })
      .catch(() => {
        toast.info("Thread saved under YOU. It can be placed later.", {
          id: pendingToast,
        });
      });
  }, [currentTopicId, handleUndo, hasExplanation, threadId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

  const busy = status === "submitted" || status === "streaming";
  const messageText = draft.trim();
  const explanationTooShort =
    !hasExplanation && messageText.length < MIN_EXPLANATION_LENGTH;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!messageText || busy || explanationTooShort) return;
    clearError();
    setDraft("");
    void sendMessage({ text: messageText });
  }

  return (
    <section className="bg-background flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border">
      <div
        className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6"
        aria-live="polite"
        aria-label="Conversation"
      >
        {currentTopicTitle && (
          <p className="text-muted-foreground text-center text-xs">
            Learning topic: {currentTopicTitle}
          </p>
        )}
        {messages.length === 0 && (
          <div className="mx-auto mt-12 max-w-lg rounded-xl border border-dashed p-6 text-center">
            <p className="font-medium">Start with what you know.</p>
            <p className="text-muted-foreground mt-2 text-sm">
              Explain this topic in your own words. Crystal will ask questions
              and offer hints—not hand you the answer.
            </p>
          </div>
        )}
        {messages.map((message) => {
          const isUser = message.role === "user";
          return (
            <article
              key={message.id}
              className={`flex ${isUser ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6 sm:max-w-[75%] ${
                  isUser
                    ? "bg-primary text-primary-foreground rounded-br-md"
                    : "bg-muted rounded-bl-md"
                }`}
              >
                <p className="mb-1 text-xs font-medium opacity-70">
                  {isUser ? "You" : "Crystal · tutor"}
                </p>
                <p className="break-words whitespace-pre-wrap">
                  {textFromMessage(message)}
                </p>
              </div>
            </article>
          );
        })}
        {busy && messages.at(-1)?.role === "user" && (
          <p className="text-muted-foreground text-sm" role="status">
            Crystal is thinking…
          </p>
        )}
        {error && (
          <div
            className="border-destructive/30 bg-destructive/5 text-destructive flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
            role="alert"
          >
            <span>
              The response could not be completed. Check your saved provider key
              and model, then try again.
            </span>
            <div className="flex shrink-0 gap-3">
              <Link
                className="underline underline-offset-4"
                href="/settings/api-keys"
              >
                API keys
              </Link>
              <Link className="underline underline-offset-4" href="/upgrade">
                Plan options
              </Link>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={submit} className="border-t p-3 sm:p-4">
        {!hasExplanation && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">
              Explain it first, in your own words.
            </p>
            <p
              className={`text-xs ${explanationTooShort ? "text-muted-foreground" : "text-primary"}`}
              aria-live="polite"
            >
              {messageText.length}/{MIN_EXPLANATION_LENGTH} characters
            </p>
          </div>
        )}
        <label htmlFor="chat-composer" className="sr-only">
          {hasExplanation
            ? "Write a response or ask for a hint"
            : "Explain what you know about this topic"}
        </label>
        <textarea
          id="chat-composer"
          className="border-input focus-visible:ring-ring min-h-24 w-full resize-y rounded-lg border bg-transparent px-3 py-2 text-sm leading-6 outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-60"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={
            hasExplanation
              ? "What do you think? Ask for a hint if you're stuck…"
              : `Explain your current understanding in at least ${MIN_EXPLANATION_LENGTH} characters…`
          }
          maxLength={50_000}
          disabled={busy}
          rows={3}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className="text-muted-foreground text-xs">
            {hasExplanation
              ? "Crystal will guide your reasoning, not give you the answer."
              : "Your explanation is required first. Chat and automatic placement use your BYOK model; provider charges may apply."}
          </p>
          {busy ? (
            <Button type="button" variant="outline" onClick={stop}>
              Stop response
            </Button>
          ) : (
            <Button
              type="submit"
              disabled={!messageText || explanationTooShort}
            >
              {hasExplanation ? "Send" : "Start tutoring"}
            </Button>
          )}
        </div>
      </form>

      {moveDialogOpen && placement && (
        <div className="bg-foreground/30 fixed inset-0 z-50 flex items-center justify-center p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="move-thread-title"
            className="bg-background w-full max-w-sm rounded-xl border p-5 shadow-xl"
          >
            <h2 id="move-thread-title" className="text-lg font-semibold">
              Move this thread
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Choose another topic, or return it to YOU.
            </p>
            <label
              htmlFor="move-thread-target"
              className="mt-4 block text-sm font-medium"
            >
              Destination
            </label>
            <select
              id="move-thread-target"
              className="border-input bg-background focus-visible:ring-ring mt-2 h-9 w-full rounded-lg border px-3 text-sm outline-none focus-visible:ring-2"
              value={moveTargetId}
              onChange={(event) => setMoveTargetId(event.target.value)}
            >
              <option value="">YOU (unplaced)</option>
              {moveTargets
                .filter((target) => target.id !== currentTopicId)
                .map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.title}
                  </option>
                ))}
            </select>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setMoveDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="button" onClick={() => void handleMove()}>
                Move thread
              </Button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
