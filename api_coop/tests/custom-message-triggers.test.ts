import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeTriggerDueAt,
  countStayNights,
  formatAutomationTimingLabel,
  selectActiveCustomTemplatesForProperty,
  shouldFireScheduledRule,
} from "../src/services/messaging.service.js";

describe("custom automated message triggers", () => {
  it("computes due timestamps for CHECK_IN, CHECK_OUT, and delayed BOOKING_CONFIRMED anchors", () => {
    // 2 days after check-in (check-in 2027-07-10 15:00Z + 48h = 2027-07-12 15:00Z)
    const twoDaysAfterCheckIn = computeTriggerDueAt("CUSTOM", "2027-07-10", "2027-07-15", 48, {
      anchorEvent: "CHECK_IN",
    });
    assert.equal(twoDaysAfterCheckIn?.toISOString(), "2027-07-12T15:00:00.000Z");

    // 3 days after check-out (check-out 2027-07-15 11:00Z + 72h = 2027-07-18 11:00Z)
    const threeDaysAfterCheckOut = computeTriggerDueAt("CUSTOM", "2027-07-10", "2027-07-15", 72, {
      anchorEvent: "CHECK_OUT",
    });
    assert.equal(threeDaysAfterCheckOut?.toISOString(), "2027-07-18T11:00:00.000Z");

    // 14 hours before check-out (2027-07-15 11:00Z - 14h = 2027-07-14 21:00Z)
    const eveningBeforeCheckout = computeTriggerDueAt("CUSTOM", "2027-07-10", "2027-07-15", -14, {
      anchorEvent: "CHECK_OUT",
    });
    assert.equal(eveningBeforeCheckout?.toISOString(), "2027-07-14T21:00:00.000Z");

    // 24 hours after booking confirmation
    const delayedBooking = computeTriggerDueAt("CUSTOM", "2027-07-10", "2027-07-15", 24, {
      anchorEvent: "BOOKING_CONFIRMED",
      bookedAt: "2027-06-01T12:00:00.000Z",
    });
    assert.equal(delayedBooking?.toISOString(), "2027-06-02T12:00:00.000Z");
  });

  it("enforces minStayNights, post-checkout guardrails, and stale last-minute booking skip", () => {
    assert.equal(countStayNights("2027-07-10", "2027-07-12"), 2);
    assert.equal(countStayNights("2027-07-10", "2027-07-15"), 5);

    // 2-night stay should NOT receive a rule requiring 4+ nights
    assert.equal(
      shouldFireScheduledRule({
        triggerType: "CUSTOM",
        anchorEvent: "CHECK_IN",
        offsetHours: 48,
        minStayNights: 4,
        checkInIso: "2027-07-10",
        checkOutIso: "2027-07-12",
        bookedAt: "2027-06-01T10:00:00.000Z",
        now: new Date("2027-07-12T16:00:00.000Z"),
      }),
      false
    );

    // 5-night stay DOES receive it once due
    assert.equal(
      shouldFireScheduledRule({
        triggerType: "CUSTOM",
        anchorEvent: "CHECK_IN",
        offsetHours: 48,
        minStayNights: 4,
        checkInIso: "2027-07-10",
        checkOutIso: "2027-07-15",
        bookedAt: "2027-06-01T10:00:00.000Z",
        now: new Date("2027-07-12T16:00:00.000Z"),
      }),
      true
    );

    // Last-minute booking (booked 1 day before check-in) skips stale 7-days-before rule
    assert.equal(
      shouldFireScheduledRule({
        triggerType: "CUSTOM",
        anchorEvent: "CHECK_IN",
        offsetHours: -168,
        minStayNights: null,
        checkInIso: "2027-07-10",
        checkOutIso: "2027-07-13",
        bookedAt: "2027-07-09T12:00:00.000Z",
        now: new Date("2027-07-09T13:00:00.000Z"),
      }),
      false
    );
  });

  it("selects all enabled global + matching property custom rules and formats friendly timing labels", () => {
    const rules = [
      { id: "1", propertyId: null, triggerType: "CUSTOM", isEnabled: true },
      { id: "2", propertyId: "prop-a", triggerType: "CUSTOM", isEnabled: true },
      { id: "3", propertyId: "prop-b", triggerType: "CUSTOM", isEnabled: true },
      { id: "4", propertyId: null, triggerType: "CUSTOM", isEnabled: false },
      { id: "5", propertyId: null, triggerType: "PRE_CHECKIN", isEnabled: true },
    ];
    const active = selectActiveCustomTemplatesForProperty(rules, "prop-a");
    assert.deepEqual(
      active.map((r) => r.id),
      ["1", "2"]
    );

    assert.equal(formatAutomationTimingLabel("CHECK_IN", 48), "2 days after Check-In");
    assert.equal(formatAutomationTimingLabel("CHECK_OUT", 72), "3 days after Check-Out");
    assert.equal(formatAutomationTimingLabel("CHECK_OUT", -14), "14 hours before Check-Out");
    assert.equal(
      formatAutomationTimingLabel("BOOKING_CONFIRMED", 0),
      "Immediately at Booking Confirmation"
    );
  });
});
