import { NextResponse, type NextRequest } from "next/server";
import { reportServerError } from "@/lib/observability/safe-server-log";
import { createClient } from "@/lib/supabase/server";

function safeNext(next: string | null) {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/";
  return next;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));

  if (!code) {
    reportServerError("auth.callback_missing_code");
    return NextResponse.redirect(new URL("/login?error=auth", origin));
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (!error) return NextResponse.redirect(new URL(next, origin));

  reportServerError(
    error.code === "pkce_code_verifier_not_found"
      ? "auth.callback_pkce_verifier_missing"
      : "auth.callback_exchange_failed",
  );

  return NextResponse.redirect(new URL("/login?error=auth", origin));
}
