import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildOwnerRezAuthorizeUrl,
  buildOwnerRezCreateBookingPayload,
  createSignedOwnerRezState,
  mapOwnerRezBookingToBlock,
  normalizeManagementMode,
  validateOwnerRezIcalUrl,
  verifyOwnerRezWebhookSecret,
  verifySignedOwnerRezState,
} from "../src/services/ownerrez.service.js";

describe("ownerrez.service (PMS Mode, OAuth State, iCal & Booking Mapping)", () => {
  it("normalizes management mode safely to VMP or OWNERREZ", () => {
    assert.equal(normalizeManagementMode("OWNERREZ"), "OWNERREZ");
    assert.equal(normalizeManagementMode("VMP"), "VMP");
    assert.equal(normalizeManagementMode("OTHER"), "VMP");
    assert.equal(normalizeManagementMode(undefined), "VMP");
  });

  it("validates OwnerRez iCal URLs strictly and rejects non-OwnerRez / SSRF URLs", () => {
    const valid = validateOwnerRezIcalUrl(
      "https://app.ownerrez.com/feeds/ical/abc123def456"
    );
    assert.equal(valid.valid, true);

    const orez = validateOwnerRezIcalUrl("https://secure.orez.io/feeds/cal.ics");
    assert.equal(orez.valid, true);

    const empty = validateOwnerRezIcalUrl("   ");
    assert.equal(empty.valid, true);
    if (empty.valid) assert.equal(empty.normalized, null);

    assert.equal(validateOwnerRezIcalUrl("http://app.ownerrez.com/feeds/1").valid, false);
    assert.equal(validateOwnerRezIcalUrl("https://localhost/feed.ics").valid, false);
    assert.equal(validateOwnerRezIcalUrl("https://169.254.169.254/latest").valid, false);
    assert.equal(validateOwnerRezIcalUrl("https://evil.example.com/feed.ics").valid, false);
    assert.equal(validateOwnerRezIcalUrl("mock://ownerrez?dates=2026-08-01:2026-08-04", false).valid, false);
    assert.equal(validateOwnerRezIcalUrl("mock://ownerrez?dates=2026-08-01:2026-08-04", true).valid, true);
  });

  it("signs and verifies HMAC OAuth state tokens and rejects tampered or expired state", () => {
    const secret = "test-ownerrez-secret";
    const now = 1_700_000_000_000;
    const state = createSignedOwnerRezState("user-123", secret, now);

    const ok = verifySignedOwnerRezState(state, secret, now + 60_000);
    assert.equal(ok.valid, true);
    if (ok.valid) assert.equal(ok.userId, "user-123");

    const tampered = verifySignedOwnerRezState(`${state}x`, secret, now + 60_000);
    assert.equal(tampered.valid, false);

    const expired = verifySignedOwnerRezState(state, secret, now + 20 * 60 * 1000);
    assert.equal(expired.valid, false);

    const authUrl = buildOwnerRezAuthorizeUrl({
      clientId: "c_test123",
      oauthBaseUrl: "https://app.ownerrez.com/oauth",
      redirectUri: "https://api.example.com/api/integrations/ownerrez/oauth/callback",
      state,
    });
    assert.ok(authUrl.startsWith("https://app.ownerrez.com/oauth/authorize?"));
    assert.ok(authUrl.includes("client_id=c_test123"));
    assert.ok(authUrl.includes("response_type=code"));
  });

  it("maps OwnerRez bookings/blocks accurately and builds VMP -> OwnerRez booking payloads", () => {
    const active = mapOwnerRezBookingToBlock({
      id: 99,
      status: "active",
      arrival: "2026-08-10T15:00:00Z",
      departure: "2026-08-14T11:00:00Z",
      title: "Airbnb - John Doe",
      is_block: false,
    });
    assert.deepEqual(active, {
      startDate: "2026-08-10",
      endDate: "2026-08-14",
      notes: "Airbnb - John Doe",
    });

    const cancelled = mapOwnerRezBookingToBlock({
      id: 100,
      status: "canceled",
      arrival: "2026-08-15",
      departure: "2026-08-18",
    });
    assert.equal(cancelled, null);

    const payload = buildOwnerRezCreateBookingPayload({
      ownerrezPropertyId: "45678",
      bookingId: "bk-abc",
      checkIn: "2026-09-01",
      checkOut: "2026-09-05",
      guestCount: 4,
      guestFirstName: "Jane",
      guestLastName: "Smith",
      guestEmail: "jane@example.com",
      guestPhone: "+15551234567",
      totalAmountCents: 118_000,
      hostNetCents: 100_000,
    });
    assert.equal(payload.property_id, 45678);
    assert.equal(payload.arrival, "2026-09-01");
    assert.equal(payload.departure, "2026-09-05");
    assert.equal(payload.adults, 4);
    assert.ok(String(payload.notes).includes("bk-abc"));

    assert.equal(verifyOwnerRezWebhookSecret("abc", "abc"), true);
    assert.equal(verifyOwnerRezWebhookSecret("wrong", "abc"), false);
    assert.equal(verifyOwnerRezWebhookSecret(undefined, undefined), true);
  });
});
