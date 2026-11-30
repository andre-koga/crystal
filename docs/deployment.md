# Deployment readiness

Crystal uses a separate Production Supabase project and a Vercel Production
deployment with Production-only environment values. Production access remains
protected by Vercel Authentication. The former Preview Supabase project was
retired to stay within the personal Free-plan project limit; `upwards` was
preserved. Do not reuse credentials across environments, expose Production
publicly, or enable live billing without approval.

## Vercel environment variables

Set values per environment (Development, Preview, Production). Keep the
server-only values private in Vercel; only names prefixed with
`NEXT_PUBLIC_` are intended for browser use.

| Variable                                                                           | Scope                            | Purpose                                                                                                                                                                       |
| ---------------------------------------------------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`                                                             | Public                           | Canonical origin for auth callbacks and Stripe return URLs                                                                                                                    |
| `NEXT_PUBLIC_SUPABASE_URL`                                                         | Public                           | Supabase project URL                                                                                                                                                          |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                                             | Public                           | Supabase publishable key                                                                                                                                                      |
| `SUPABASE_SERVICE_ROLE_KEY`                                                        | Server only                      | Owner-scoped server mutations, account deletion, and webhook writes                                                                                                           |
| `KEY_ENCRYPTION_SECRET`                                                            | Server only                      | Base64-encoded 32-byte key-encryption secret                                                                                                                                  |
| `KEY_ENCRYPTION_CURRENT_VERSION`                                                   | Server only                      | Current encryption-key version (currently `1`)                                                                                                                                |
| `SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID` / `SUPABASE_AUTH_EXTERNAL_GITHUB_SECRET` | Server only                      | Optional GitHub OAuth credentials                                                                                                                                             |
| `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` / `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` | Server only                      | Optional Google OAuth credentials                                                                                                                                             |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`                                               | Server only, deployment-specific | For multi-instance/self-hosted deployments when required by the installed Next.js version; use one stable key shared by all instances and verify the hosting provider's setup |
| `PAYWALL_ENABLED`                                                                  | Server only                      | Leave `false` until prices and free-plan allowances are approved                                                                                                              |
| `STRIPE_SECRET_KEY`                                                                | Server only                      | T011 currently accepts test-mode keys only (`sk_test_` or `rk_test_`)                                                                                                         |
| `STRIPE_WEBHOOK_SECRET`                                                            | Server only                      | Test-mode signing secret for `/api/stripe/webhook`                                                                                                                            |
| `STRIPE_PRO_PRICE_ID`                                                              | Server only                      | Test-mode recurring Price ID; pricing is not yet finalized                                                                                                                    |

The source of truth for local variable names is `.env.example`. Never commit
real values, put service-role/encryption/Stripe secrets in `NEXT_PUBLIC_`
variables, or reuse a key across environments.

## Supabase Auth and schema

For each hosted project, apply the checked-in migrations and run the database
tests before connecting the app. Set the Auth Site URL to the environment's
`NEXT_PUBLIC_SITE_URL`, and add that origin's `/auth/callback` URL to the
redirect allowlist. When enabling OAuth, register Supabase's own
`/auth/v1/callback` URL with the provider and store the provider credentials in
the matching server-only environment variables.

The Production Supabase project `crystal-production` is in `us-east-2`; all six
checked-in migrations are applied. Its Auth Site URL and `/auth/callback`
allowlist use the protected Production Vercel domain. The project is on the
Free plan and may pause after a week of inactivity. Email magic links use PKCE
and must be opened in the same browser that requested them. Keep GitHub and
Google sign-in unavailable until their Supabase OAuth providers are configured
with approved credentials.

## Stripe

T011 is deliberately test-only: live API keys and live-mode webhook events are
rejected in code. No Stripe product or price currently exists, and the final
price/free-plan limits are undecided. Keep `PAYWALL_ENABLED=false` until those
decisions are approved and a test-mode Checkout/Portal/webhook walkthrough has
passed. Do not create live-mode products or enable live billing as part of
preview setup.

The webhook must receive a test signing secret and the subscription lifecycle
events used by T011. Account deletion cancels open subscriptions through the
same test-mode API client before deleting user data; if billing cannot be
verified or canceled, deletion fails closed.

## Errors and secret-safe logs

Application-owned API errors are generic. Safe server error events contain only
an allowlisted event code; the entitlement log contains only the action, plan,
enforcement state, outcome, limit, and aggregate usage. Application code does
not pass exception objects, keys, messages, or payment payloads to these logs.
Vercel runtime logs can provide a basic operational view, but Next/Vercel may
also report unhandled exceptions independently. No external error-monitoring
provider or DSN is configured; choose one and verify its scrubbing behavior
before adding it.

## Launch gate

Before removing Vercel Authentication protection or treating the app as
public/launch-ready, get explicit approval; settle pricing and limits, provision
test-mode billing credentials and a test price, and run the full acceptance
walkthrough. Public Production release and live Stripe remain explicit approval
gates.
