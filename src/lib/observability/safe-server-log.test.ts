import { afterEach, describe, expect, it, vi } from "vitest";
import { reportServerError } from "./safe-server-log";

describe("safe server error logging", () => {
  afterEach(() => vi.restoreAllMocks());

  it("emits only a fixed event code, without an error payload", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    reportServerError("account.export_failed");

    expect(errorSpy).toHaveBeenCalledOnce();
    expect(errorSpy).toHaveBeenCalledWith("[crystal:error]", {
      code: "account.export_failed",
    });
  });
});
