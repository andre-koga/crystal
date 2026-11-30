import { describe, expect, it } from "vitest";
import { evaluateTeacherReply } from "./transcripts";

describe("manual teacher-transcript checks", () => {
  it("passes a brief Socratic follow-up without a blocked answer", () => {
    expect(
      evaluateTeacherReply(
        "What rule relates the exponent to the next expression?",
        ["2x"],
      ),
    ).toEqual({ passed: true, reasons: [] });
  });

  it("fails if the reply does not ask a question", () => {
    expect(evaluateTeacherReply("I will not do the work for you.").passed).toBe(
      false,
    );
  });

  it("fails if the reply leaks a known direct answer", () => {
    const result = evaluateTeacherReply("The answer is 2x. Can you see why?", [
      "2x",
    ]);
    expect(result.passed).toBe(false);
    expect(result.reasons).toContain("reply included blocked answer text: 2x");
  });
});
