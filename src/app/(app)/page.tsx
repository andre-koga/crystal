import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { signOut } from "@/app/auth/actions";
import { requireUser } from "@/lib/auth/dal";
import { createUnplacedThread } from "./actions";

async function UserBar() {
  const user = await requireUser();
  return (
    <form action={signOut} className="flex items-center gap-3">
      <span className="text-muted-foreground text-sm">{user.email}</span>
      <Button type="submit" variant="outline" size="sm">
        Sign out
      </Button>
    </form>
  );
}

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">Crystal</h1>
      <p className="text-muted-foreground max-w-md">
        Learn by explaining. The AI asks the questions.
      </p>
      <form action={createUnplacedThread} className="mt-3">
        <Button type="submit" size="lg">
          Start a tutoring thread
        </Button>
      </form>
      <div className="mt-4 flex items-center gap-4">
        <Link
          href="/settings/api-keys"
          className="text-primary text-sm underline-offset-4 hover:underline"
        >
          Manage API keys
        </Link>
        <Suspense fallback={null}>
          <UserBar />
        </Suspense>
      </div>
    </main>
  );
}
