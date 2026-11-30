import { describe, expect, it } from "vitest";
import { chatRequestSchema, validateUserMessage } from "./validation";

const threadId = "d2d8b31d-9062-48dd-8f96-18a7b4aa9b3d";

describe("chat request validation", () => {
  it("requires at least 150 characters for the first explanation", () => {
    expect(validateUserMessage("a".repeat(149), false)).toEqual({
      ok: false,
      error:
        "Start by explaining what you know in your own words (150 characters minimum).",
    });
    expect(validateUserMessage("a".repeat(150), false)).toEqual({
      ok: true,
      text: "a".repeat(150),
      kind: "explanation",
    });
  });

  it("allows short follow-ups only after an explanation exists", () => {
    expect(validateUserMessage("Can I get a hint?", true)).toEqual({
      ok: true,
      text: "Can I get a hint?",
      kind: "reply",
    });
    expect(validateUserMessage("Can I get a hint?", false).ok).toBe(false);
  });

  it("trims whitespace and rejects empty or oversized messages", () => {
    expect(validateUserMessage("   ", true).ok).toBe(false);
    expect(
      validateUserMessage("  " + "a".repeat(150) + "  ", false),
    ).toMatchObject({
      ok: true,
      text: "a".repeat(150),
      kind: "explanation",
    });
    expect(validateUserMessage("a".repeat(50_001), true).ok).toBe(false);
  });

  it("accepts only the thread id and latest text, not a client-supplied history", () => {
    expect(
      chatRequestSchema.safeParse({ threadId, text: "A thought", messages: [] })
        .success,
    ).toBe(false);
    expect(
      chatRequestSchema.safeParse({ threadId, text: "A thought" }).success,
    ).toBe(true);
    expect(
      chatRequestSchema.safeParse({ threadId: "not-a-uuid", text: "A thought" })
        .success,
    ).toBe(false);
  });
});
