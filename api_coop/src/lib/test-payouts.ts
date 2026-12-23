import { env } from "../config/env.js";

export const FAKE_TEST_CONNECT_PREFIX = "acct_test_fake_";

/**
 * Double-gated safety check: fake host payout accounts are ONLY allowed in
 * local/test environments using a Stripe test secret key (`sk_test_...`).
 * Never enabled in staging or production.
 */
export function isTestFakePayoutEnabled(
  appEnv: string = env.APP_ENV,
  stripeSecretKey: string = env.STRIPE_SECRET_KEY
): boolean {
  return (
    (appEnv === "local" || appEnv === "test") &&
    stripeSecretKey.startsWith("sk_test_")
  );
}

export function isFakeTestPayoutAccount(
  connectAccountId: string | null | undefined,
  appEnv: string = env.APP_ENV,
  stripeSecretKey: string = env.STRIPE_SECRET_KEY
): boolean {
  return (
    isTestFakePayoutEnabled(appEnv, stripeSecretKey) &&
    typeof connectAccountId === "string" &&
    connectAccountId.startsWith(FAKE_TEST_CONNECT_PREFIX)
  );
}

export function buildFakeTestConnectAccountId(hostId: string): string {
  const suffix = hostId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 16) || "host";
  return `${FAKE_TEST_CONNECT_PREFIX}${suffix}`;
}
