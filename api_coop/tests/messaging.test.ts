import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_AUTOMATION_TEMPLATES,
  computeTriggerDueAt,
  renderMessageTemplate,
  selectEffectiveTemplate,
} from "../src/services/messaging.service.js";

describe("messaging.service (templates, merge tags & schedule timing)", () => {
  it("renders all merge tags accurately and hides private address when absent", () => {
    const preCheckIn = DEFAULT_AUTOMATION_TEMPLATES.find((t) => t.triggerType === "PRE_CHECKIN")!;
    const rendered = renderMessageTemplate(preCheckIn.bodyTemplate, {
      guestName: "Jordan",
      hostName: "Taylor",
      propertyTitle: "Red Rock Sanctuary",
      city: "Sedona",
      state: "AZ",
      address: "735 Jordan Rd",
      checkIn: "2027-07-10",
      checkOut: "2027-07-14",
      guestCount: 4,
    });

    assert.match(rendered, /Hi Jordan/);
    assert.match(rendered, /Red Rock Sanctuary/);
    assert.match(rendered, /735 Jordan Rd, Sedona, AZ/);
    assert.match(rendered, /2027-07-10/);
    assert.match(rendered, /Taylor/);

    const redacted = renderMessageTemplate("Address: {{address}}", {
      guestName: "Jordan",
      hostName: "Taylor",
      propertyTitle: "Red Rock Sanctuary",
      city: "Sedona",
      state: "AZ",
      address: null,
    });
    assert.match(redacted, /provided after confirmation/i);
  });

  it("computes accurate UTC trigger timestamps for PRE_CHECKIN, MID_STAY, and POST_CHECKOUT", () => {
    // 72 hours before 2027-07-10T15:00:00Z -> 2027-07-07T15:00:00Z
    const pre = computeTriggerDueAt("PRE_CHECKIN", "2027-07-10", "2027-07-14", -72);
    assert.equal(pre?.toISOString(), "2027-07-07T15:00:00.000Z");

    // 24 hours after check-in -> 2027-07-11T15:00:00Z
    const mid = computeTriggerDueAt("MID_STAY", "2027-07-10", "2027-07-14", 24);
    assert.equal(mid?.toISOString(), "2027-07-11T15:00:00.000Z");

    // 2 hours after checkout (11:00 UTC) -> 2027-07-14T13:00:00Z
    const post = computeTriggerDueAt("POST_CHECKOUT", "2027-07-10", "2027-07-14", 2);
    assert.equal(post?.toISOString(), "2027-07-14T13:00:00.000Z");

    // BOOKING_CONFIRMED is event-driven (no scheduled anchor)
    assert.equal(computeTriggerDueAt("BOOKING_CONFIRMED", "2027-07-10", "2027-07-14", 0), null);
  });

  it("prefers property-specific overrides over global defaults and respects disabled overrides", () => {
    const propA = "11111111-1111-4111-8111-111111111111";
    const propB = "22222222-2222-4222-8222-222222222222";
    const templates = [
      { id: "global-1", propertyId: null, triggerType: "PRE_CHECKIN", isEnabled: true },
      { id: "override-a", propertyId: propA, triggerType: "PRE_CHECKIN", isEnabled: true },
      { id: "override-b-off", propertyId: propB, triggerType: "PRE_CHECKIN", isEnabled: false },
    ];

    assert.equal(selectEffectiveTemplate(templates, propA, "PRE_CHECKIN")?.id, "override-a");
    // Property B explicitly paused -> should NOT fall back to global!
    assert.equal(selectEffectiveTemplate(templates, propB, "PRE_CHECKIN"), null);
    // Property C has no override -> inherits global default
    assert.equal(
      selectEffectiveTemplate(templates, "33333333-3333-4333-8333-333333333333", "PRE_CHECKIN")?.id,
      "global-1"
    );
  });
});
