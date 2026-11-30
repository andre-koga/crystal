import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  reportServerError: vi.fn(),
  exchangeCodeForSession: vi.fn(),
}));

vi.mock("@/lib/observability/safe-server-log", () => ({
  reportServerError: mocks.reportServerError,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

function request(url: string) {
  return new NextRequest(url);
}

describe("auth callback", () => {
  afterEach(() => vi.resetAllMocks());

  it("returns to login and logs a fixed code when the callback has no code", async () => {
    const response = await GET(
      request("https://crystal.example/auth/callback"),
    );

    expect(response.headers.get("location")).toBe(
      "https://crystal.example/login?error=auth",
    );
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.reportServerError).toHaveBeenCalledWith(
      "auth.callback_missing_code",
    );
  });

  it("exchanges the code and redirects to the safe next path", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
    mocks.createClient.mockResolvedValue({
      auth: { exchangeCodeForSession: mocks.exchangeCodeForSession },
    });

    const response = await GET(
      request(
        "https://crystal.example/auth/callback?code=auth-code&next=%2Fsettings",
      ),
    );

    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("auth-code");
    expect(response.headers.get("location")).toBe(
      "https://crystal.example/settings",
    );
    expect(mocks.reportServerError).not.toHaveBeenCalled();
  });

  it("logs only the PKCE verifier category and returns a generic error redirect", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({
      error: {
        code: "pkce_code_verifier_not_found",
        message: "private auth details",
      },
    });
    mocks.createClient.mockResolvedValue({
      auth: { exchangeCodeForSession: mocks.exchangeCodeForSession },
    });

    const response = await GET(
      request("https://crystal.example/auth/callback?code=auth-code"),
    );

    expect(response.headers.get("location")).toBe(
      "https://crystal.example/login?error=auth",
    );
    expect(mocks.reportServerError).toHaveBeenCalledWith(
      "auth.callback_pkce_verifier_missing",
    );
    expect(JSON.stringify(mocks.reportServerError.mock.calls)).not.toContain(
      "private auth details",
    );
  });

  it("uses a generic log category for other code-exchange failures", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({
      error: { code: "invalid_grant", message: "private auth details" },
    });
    mocks.createClient.mockResolvedValue({
      auth: { exchangeCodeForSession: mocks.exchangeCodeForSession },
    });

    await GET(request("https://crystal.example/auth/callback?code=auth-code"));

    expect(mocks.reportServerError).toHaveBeenCalledWith(
      "auth.callback_exchange_failed",
    );
    expect(JSON.stringify(mocks.reportServerError.mock.calls)).not.toContain(
      "private auth details",
    );
  });
});
