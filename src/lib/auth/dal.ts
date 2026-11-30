import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Authoritative session check: asks the Supabase Auth server, not just the cookie.
// Route handlers use the nullable form to return JSON 401s; pages use requireUser.
export async function getAuthenticatedUser() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return null;
  }
  return data.user;
}

// Every page that touches user data must use this redirecting form.
export async function requireUser() {
  // Supabase reads the clock while loading a session, which Next rejects during
  // prerendering with Cache Components enabled. Wait for a real request first.
  await connection();
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}
