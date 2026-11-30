import "server-only";

export type SafeServerErrorCode =
  | "account.export_failed"
  | "account.billing_lookup_failed"
  | "account.stripe_unavailable"
  | "account.stripe_cancel_failed"
  | "account.session_end_failed"
  | "account.auth_delete_failed"
  | "account.delete_failed"
  | "chat.storage_read_failed"
  | "chat.entitlement_check_failed"
  | "chat.provider_setup_failed"
  | "chat.persistence_failed"
  | "chat.assistant_message_persist_failed"
  | "chat.stream_start_failed"
  | "provider_key.load_failed"
  | "provider_key.encryption_failed"
  | "provider_key.verification_failed"
  | "provider_key.persistence_failed"
  | "billing.checkout_failed"
  | "billing.portal_failed"
  | "billing.webhook_sync_failed"
  | "auth.callback_missing_code"
  | "auth.callback_pkce_verifier_missing"
  | "auth.callback_exchange_failed";

// Vercel captures this event code in runtime logs. Never pass exception objects,
// request data, user IDs, model output, keys, or Stripe/Supabase payloads here.
export function reportServerError(code: SafeServerErrorCode) {
  console.error("[crystal:error]", { code });
}
