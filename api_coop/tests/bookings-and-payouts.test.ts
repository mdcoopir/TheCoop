import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/db/index.js";
import { stripe } from "../src/lib/stripe.js";
import {
  calculateBookingPricing,
  releaseExpiredPendingBookings,
} from "../src/services/bookings.service.js";
import { processDueBookingPayouts } from "../src/services/booking-payout.service.js";
import {
  isFakeTestPayoutAccount,
  isTestFakePayoutEnabled,
} from "../src/lib/test-payouts.js";
import { chainQuery } from "./helpers/drizzle-mock.js";

describe("calculateBookingPricing", () => {
  it("computes nights, subtotal, basis-point service fee, and total accurately", () => {
    const result = calculateBookingPricing({
      checkIn: "2027-06-10",
      checkOut: "2027-06-14",
      baseNightlyRateCents: 15_000,
      cleaningFeeCents: 7_500,
      serviceFeeBasisPoints: 1_250, // 12.5%
    });
    assert.deepEqual(result, {
      nights: 4,
      subtotalCents: 60_000,
      serviceFeeCents: 7_500,
      totalAmountCents: 75_000,
    });
  });

  it("rounds fractional cents on service fees", () => {
    const result = calculateBookingPricing({
      checkIn: "2027-06-10",
      checkOut: "2027-06-11",
      baseNightlyRateCents: 9_999,
      cleaningFeeCents: 0,
      serviceFeeBasisPoints: 1_050, // 10.5% -> 1049.895 -> 1050
    });
    assert.equal(result.serviceFeeCents, 1_050);
    assert.equal(result.totalAmountCents, 11_049);
  });
});

describe("processDueBookingPayouts", () => {
  it("transfers net host amount with a deterministic Stripe idempotency key", async () => {
    const bookingId = "22222222-2222-4222-8222-222222222222";
    const selectMock = mock.method(db, "select", () =>
      chainQuery([
        {
          id: bookingId,
          checkIn: "2027-01-10",
          totalAmountCents: 50_000,
          serviceFeeCents: 5_000,
          stripePaymentIntentId: "pi_123",
          hostConnectId: "acct_host_123",
        },
      ])
    );

    const updateCalls: any[] = [];
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([{ id: bookingId }]);
      const origSet = builder.set;
      builder.set = (values: any) => {
        updateCalls.push(values);
        return origSet(values);
      };
      return builder;
    });

    const transferMock = mock.method(
      stripe.transfers,
      "create",
      async () => ({ id: "tr_payout_1" }) as any
    );

    try {
      const summary = await processDueBookingPayouts();
      assert.deepEqual(summary, { checked: 1, paid: 1, failed: 0 });

      assert.equal(transferMock.mock.callCount(), 1);
      const [params, options] = transferMock.mock.calls[0]!.arguments as any[];
      assert.equal(params.amount, 45_000);
      assert.equal(params.destination, "acct_host_123");
      assert.equal(options.idempotencyKey, `booking-payout-${bookingId}`);

      assert.equal(updateCalls[0].payoutStatus, "PROCESSING");
      assert.equal(updateCalls[1].payoutStatus, "PAID");
      assert.equal(updateCalls[1].payoutTransferId, "tr_payout_1");
    } finally {
      selectMock.mock.restore();
      updateMock.mock.restore();
      transferMock.mock.restore();
    }
  });

  it("skips a booking if another worker already claimed it", async () => {
    const selectMock = mock.method(db, "select", () =>
      chainQuery([
        {
          id: "33333333-3333-4333-8333-333333333333",
          checkIn: "2027-01-10",
          totalAmountCents: 50_000,
          serviceFeeCents: 5_000,
          stripePaymentIntentId: "pi_456",
          hostConnectId: "acct_host_456",
        },
      ])
    );
    const updateMock = mock.method(db, "update", () => chainQuery([]));
    const transferMock = mock.method(stripe.transfers, "create", async () => {
      assert.fail("should not call Stripe when claim fails");
    });

    try {
      const summary = await processDueBookingPayouts();
      assert.deepEqual(summary, { checked: 1, paid: 0, failed: 0 });
      assert.equal(transferMock.mock.callCount(), 0);
    } finally {
      selectMock.mock.restore();
      updateMock.mock.restore();
      transferMock.mock.restore();
    }
  });

  it("marks payout FAILED when host payout account is missing", async () => {
    const bookingId = "44444444-4444-4444-8444-444444444444";
    const selectMock = mock.method(db, "select", () =>
      chainQuery([
        {
          id: bookingId,
          checkIn: "2027-01-10",
          totalAmountCents: 30_000,
          serviceFeeCents: 3_000,
          stripePaymentIntentId: "pi_789",
          hostConnectId: null,
        },
      ])
    );
    const statuses: string[] = [];
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([{ id: bookingId }]);
      const origSet = builder.set;
      builder.set = (values: any) => {
        statuses.push(values.payoutStatus);
        return origSet(values);
      };
      return builder;
    });
    const transferMock = mock.method(stripe.transfers, "create", async () => {
      assert.fail("should not call Stripe when host Connect account is missing");
    });
    const consoleMock = mock.method(console, "error", () => {});

    try {
      const summary = await processDueBookingPayouts();
      assert.deepEqual(summary, { checked: 1, paid: 0, failed: 1 });
      assert.deepEqual(statuses, ["PROCESSING", "FAILED"]);
    } finally {
      selectMock.mock.restore();
      updateMock.mock.restore();
      transferMock.mock.restore();
      consoleMock.mock.restore();
    }
  });

  it("simulates payout without calling Stripe for acct_test_fake_ accounts in local/test only", async () => {
    assert.equal(isTestFakePayoutEnabled("test", "sk_test_123"), true);
    assert.equal(isTestFakePayoutEnabled("local", "sk_test_123"), true);
    assert.equal(isTestFakePayoutEnabled("production", "sk_test_123"), false);
    assert.equal(isTestFakePayoutEnabled("staging", "sk_test_123"), false);
    assert.equal(isTestFakePayoutEnabled("test", "sk_live_123"), false);
    assert.equal(
      isFakeTestPayoutAccount("acct_test_fake_demo123", "production", "sk_test_123"),
      false
    );

    const bookingId = "77777777-7777-4777-8777-777777777777";
    const selectMock = mock.method(db, "select", () =>
      chainQuery([
        {
          id: bookingId,
          checkIn: "2027-01-10",
          totalAmountCents: 40_000,
          serviceFeeCents: 4_000,
          stripePaymentIntentId: "pi_test_fake",
          hostConnectId: "acct_test_fake_host1",
        },
      ])
    );

    const updateCalls: any[] = [];
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([{ id: bookingId }]);
      const origSet = builder.set;
      builder.set = (values: any) => {
        updateCalls.push(values);
        return origSet(values);
      };
      return builder;
    });
    const transferMock = mock.method(stripe.transfers, "create", async () => {
      assert.fail("should not call live Stripe transfers for fake test payout account");
    });

    try {
      const summary = await processDueBookingPayouts();
      assert.deepEqual(summary, { checked: 1, paid: 1, failed: 0 });
      assert.equal(transferMock.mock.callCount(), 0);
      assert.equal(updateCalls[1].payoutStatus, "PAID");
      assert.match(updateCalls[1].payoutTransferId, /^tr_test_fake_/);
    } finally {
      selectMock.mock.restore();
      updateMock.mock.restore();
      transferMock.mock.restore();
    }
  });
});

describe("releaseExpiredPendingBookings", () => {
  it("cancels abandoned Stripe PaymentIntent and releases calendar hold", async () => {
    const bookingId = "55555555-5555-4555-8555-555555555555";
    const selectMock = mock.method(db, "select", () =>
      chainQuery([{ id: bookingId, stripePaymentIntentId: "pi_abandoned" }])
    );
    const retrieveMock = mock.method(
      stripe.paymentIntents,
      "retrieve",
      async () => ({ id: "pi_abandoned", status: "requires_payment_method" }) as any
    );
    const cancelMock = mock.method(
      stripe.paymentIntents,
      "cancel",
      async () => ({ id: "pi_abandoned", status: "canceled" }) as any
    );

    let deletedHold = false;
    const txMock = mock.method(db, "transaction", async (cb: any) => {
      const tx = {
        update: () => chainQuery([{ id: bookingId }]),
        delete: () => {
          deletedHold = true;
          return chainQuery([]);
        },
      };
      return await cb(tx);
    });

    try {
      const summary = await releaseExpiredPendingBookings(30);
      assert.deepEqual(summary, { checked: 1, released: 1, skipped: 0, failed: 0 });
      assert.equal(cancelMock.mock.callCount(), 1);
      assert.equal(deletedHold, true);
    } finally {
      selectMock.mock.restore();
      retrieveMock.mock.restore();
      cancelMock.mock.restore();
      txMock.mock.restore();
    }
  });

  it("skips bookings whose PaymentIntent already succeeded", async () => {
    const selectMock = mock.method(db, "select", () =>
      chainQuery([
        { id: "66666666-6666-4666-8666-666666666666", stripePaymentIntentId: "pi_paid" },
      ])
    );
    const retrieveMock = mock.method(
      stripe.paymentIntents,
      "retrieve",
      async () => ({ id: "pi_paid", status: "succeeded" }) as any
    );
    const cancelMock = mock.method(stripe.paymentIntents, "cancel", async () => {
      assert.fail("must not cancel a succeeded PaymentIntent");
    });
    const txMock = mock.method(db, "transaction", async () => {
      assert.fail("must not cancel a booking with a succeeded PaymentIntent");
    });

    try {
      const summary = await releaseExpiredPendingBookings(30);
      assert.deepEqual(summary, { checked: 1, released: 0, skipped: 1, failed: 0 });
    } finally {
      selectMock.mock.restore();
      retrieveMock.mock.restore();
      cancelMock.mock.restore();
      txMock.mock.restore();
    }
  });
});
