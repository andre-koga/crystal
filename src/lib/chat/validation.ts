import { z } from "zod";
import {
  MAX_CHAT_MESSAGE_LENGTH,
  MIN_EXPLANATION_LENGTH,
} from "@/lib/teacher/rules";

export const chatRequestSchema = z
  .object({
    threadId: z.string().uuid(),
    text: z.string().trim().min(1).max(MAX_CHAT_MESSAGE_LENGTH),
  })
  .strict();

export type ChatRequest = z.infer<typeof chatRequestSchema>;

export type ValidatedUserMessage =
  | { ok: true; text: string; kind: "explanation" | "reply" }
  | { ok: false; error: string };

export function validateUserMessage(
  value: string,
  hasExplanation: boolean,
): ValidatedUserMessage {
  const text = value.trim();
  if (text.length === 0) {
    return { ok: false, error: "Write a message before sending." };
  }
  if (text.length > MAX_CHAT_MESSAGE_LENGTH) {
    return { ok: false, error: "Messages must be 50,000 characters or fewer." };
  }
  if (!hasExplanation && text.length < MIN_EXPLANATION_LENGTH) {
    return {
      ok: false,
      error: `Start by explaining what you know in your own words (${MIN_EXPLANATION_LENGTH} characters minimum).`,
    };
  }

  return { ok: true, text, kind: hasExplanation ? "reply" : "explanation" };
}
