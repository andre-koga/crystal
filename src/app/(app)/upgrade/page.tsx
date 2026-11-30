import Link from "next/link";

type Props = {
  searchParams: Promise<{ limit?: string; error?: string }>;
};

const limitLabels: Record<string, string> = {
  topics: "topics",
  threads: "threads",
  messages: "messages",
};

export const metadata = { title: "Plan limit · Crystal" };

export default async function UpgradePage({ searchParams }: Props) {
  const query = await searchParams;
  const limit = query.limit ? limitLabels[query.limit] : null;

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <section className="bg-card w-full max-w-lg rounded-xl border p-6 text-center shadow-sm sm:p-8">
        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          Crystal plan
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          {limit
            ? `Free-plan ${limit} limit reached`
            : "Plan access is unavailable"}
        </h1>
        <p className="text-muted-foreground mt-3 text-sm leading-6">
          {query.error === "plan"
            ? "We could not verify your plan. Please try again in a moment."
            : "Crystal Pro will unlock more room for your learning graph and tutoring threads. Plan details are not configured yet."}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            href="/"
            className="border-border bg-background hover:bg-muted inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium transition-colors"
          >
            Back to your graph
          </Link>
          <Link
            href="/settings/api-keys"
            className="bg-primary text-primary-foreground hover:bg-primary/80 inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium transition-colors"
          >
            Manage API keys
          </Link>
          <Link
            href="/settings/billing"
            className="border-border bg-background hover:bg-muted inline-flex h-9 items-center rounded-lg border px-3 text-sm font-medium transition-colors"
          >
            Billing settings
          </Link>
        </div>
      </section>
    </main>
  );
}
