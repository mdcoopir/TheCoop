import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV ??= "test";
process.env.APP_ENV ??= "test";
process.env.DATABASE_URL ??= "postgresql://localhost:5432/testdb";
process.env.STRIPE_SECRET_KEY ??= ["sk", "test", "local", "unit"].join("_");
process.env.STRIPE_WEBHOOK_SECRET ??= ["whsec", "local", "unit"].join("_");
process.env.GCP_PROJECT_ID ??= "test-project";
process.env.GCS_MEDIA_BUCKET ??= "test-bucket";
process.env.CDN_BASE_URL ??= "https://storage.googleapis.com/test-bucket";

const {
  buildPayPalPaymentRef,
  extractPayPalCaptureId,
  formatCentsToPayPalUsd,
  getPayPalApiBaseUrl,
  isPayPalConfigured,
  isPayPalPaymentRef,
} = await import("../src/services/paypal.service.js");

test("paypal.service helpers format USD, detect payment refs, and resolve sandbox vs live endpoints", () => {
  assert.equal(formatCentsToPayPalUsd(18550), "185.50");
  assert.equal(formatCentsToPayPalUsd(9900), "99.00");

  assert.equal(getPayPalApiBaseUrl("sandbox"), "https://api-m.sandbox.paypal.com");
  assert.equal(getPayPalApiBaseUrl("live"), "https://api-m.paypal.com");

  assert.equal(isPayPalConfigured("cid", "secret"), true);
  assert.equal(isPayPalConfigured("", "secret"), false);
  assert.equal(isPayPalConfigured("cid", undefined), false);

  const ref = buildPayPalPaymentRef("5O190127TN364715T");
  assert.equal(ref, "paypal:5O190127TN364715T");
  assert.equal(isPayPalPaymentRef(ref), true);
  assert.equal(extractPayPalCaptureId(ref), "5O190127TN364715T");

  assert.equal(isPayPalPaymentRef("pi_3Q12345"), false);
  assert.equal(extractPayPalCaptureId("pi_3Q12345"), null);
});
