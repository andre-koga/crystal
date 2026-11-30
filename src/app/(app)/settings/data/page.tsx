import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/dal";
import { DataControls } from "./data-controls";

export const metadata = { title: "Your data · Crystal" };

async function DataSettings() {
  await requireUser();
  return <DataControls />;
}

export default function DataPage() {
  return (
    <main className="flex flex-1 flex-col items-center px-4 py-10 sm:px-6">
      <div className="w-full max-w-3xl">
        <Link
          href="/"
          className="text-primary mb-6 inline-flex h-8 items-center text-sm hover:underline"
        >
          ← Back to Crystal
        </Link>
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight">Your data</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            Download a copy of your learning data or permanently delete your
            Crystal account.
          </p>
        </div>
        <Suspense
          fallback={
            <p className="text-muted-foreground text-sm" aria-live="polite">
              Loading data settings…
            </p>
          }
        >
          <DataSettings />
        </Suspense>
      </div>
    </main>
  );
}
