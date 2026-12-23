import test from "node:test";
import assert from "node:assert/strict";

// Provide required env defaults before importing modules that parse env.ts
process.env.NODE_ENV ??= "test";
process.env.APP_ENV ??= "test";
process.env.DATABASE_URL ??= "postgresql://user:pass@localhost:5432/testdb";
process.env.STRIPE_SECRET_KEY ??= "sk_test_fake_12345";
process.env.STRIPE_WEBHOOK_SECRET ??= "whsec_fake_12345";
process.env.GCP_PROJECT_ID ??= "test-project";
process.env.GCS_MEDIA_BUCKET ??= "test-bucket";
process.env.CDN_BASE_URL ??= "https://storage.googleapis.com/test-bucket";

const { isAdminImpersonationEnabled } = await import("../src/middleware/auth.js");

test("isAdminImpersonationEnabled allows only test and local environments", () => {
  assert.equal(isAdminImpersonationEnabled("test"), true);
  assert.equal(isAdminImpersonationEnabled("local"), true);
  assert.equal(isAdminImpersonationEnabled("staging"), false);
  assert.equal(isAdminImpersonationEnabled("production"), false);
  assert.equal(isAdminImpersonationEnabled("prod"), false);
  assert.equal(isAdminImpersonationEnabled(""), false);
});
