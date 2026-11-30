# Crystal

An AI learning harness that fights brain atrophy from lazy AI use. Bring your own key, explain a topic in your own words, and the AI teaches by asking questions instead of handing out answers. Your topics live on a visual knowledge graph.

Status: MVP in development.

## Stack

Next.js (App Router) · Tailwind + shadcn/ui · Supabase · Vercel AI SDK · Stripe

## Development

```sh
pnpm install
cp .env.example .env.local   # then fill in values
pnpm dev
```

Checks run in CI: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, plus the local Supabase migration/RLS suite and a generated-types diff. Unit tests mock provider requests; they do not need real API keys or spend tokens.

## Local Supabase

Requires Docker and the Supabase CLI:

```sh
supabase start
pnpm db:test
pnpm db:types
supabase stop
```

The CLI prints local development keys at startup. These are test-only values and must not be used in production.

## Deployment readiness

See [docs/deployment.md](docs/deployment.md) for the environment-variable
inventory and approval gates. Crystal is not connected to production Supabase
or Vercel, and Stripe remains test-mode only.

## Socratic prompt smoke test

`pnpm teacher:check <user-id>` runs three short adversarial tutor transcripts with that user's saved default BYOK key. It asks for typed confirmation first, makes real model calls that may incur charges, and does not save a thread. It is not part of CI and its heuristic checks are not a safety guarantee. The script refuses hosted Supabase URLs unless `--allow-remote` is passed explicitly.

Note: this Next.js version differs from older releases (for example `proxy.ts` replaces `middleware.ts`). Read the bundled docs in `node_modules/next/dist/docs/` before changing framework-level code.
