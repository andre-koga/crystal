"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { MIN_EXPLANATION_LENGTH } from "@/lib/teacher/rules";

type ChatThreadProps = {
  threadId: string;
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
  initialMessages,
  hasExplanation: initialHasExplanation,
}: ChatThreadProps) {
  const [draft, setDraft] = useState("");
  const [hasExplanation, setHasExplanation] = useState(initialHasExplanation);
  const bottomRef = useRef<HTMLDivElement>(null);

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
            <Link
              className="underline underline-offset-4"
              href="/settings/api-keys"
            >
              API key settings
            </Link>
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
              : "Your explanation is required before tutoring begins."}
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
    </section>
  );
}
