import "./helpers/setup-env.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeMaxConcurrentSystemMessages,
  evaluateOverlapWarningForCandidate,
  evaluateSystemBannerStatus,
  pickActiveSystemMessages,
} from "../src/services/system-messages.service.js";

describe("system-messages.service (timeboxing, overlaps & >3 warning)", () => {
  const now = new Date("2026-12-20T12:00:00Z");

  it("returns EMPTY when message is blank", () => {
    assert.equal(
      evaluateSystemBannerStatus({ message: "   ", startsAt: null, endsAt: null }, now),
      "EMPTY"
    );
  });

  it("starts immediately with no expiration when both startsAt and endsAt are null", () => {
    assert.equal(
      evaluateSystemBannerStatus({ message: "Grand Opening!", startsAt: null, endsAt: null }, now),
      "ACTIVE"
    );
  });

  it("returns SCHEDULED before startsAt and EXPIRED at/after endsAt", () => {
    assert.equal(
      evaluateSystemBannerStatus(
        { message: "Future", startsAt: new Date("2026-12-21T00:00:00Z"), endsAt: null },
        now
      ),
      "SCHEDULED"
    );
    assert.equal(
      evaluateSystemBannerStatus(
        { message: "Past", startsAt: null, endsAt: new Date("2026-12-20T12:00:00Z") },
        now
      ),
      "EXPIRED"
    );
  });

  it("allows up to 3 overlapping messages with no warning and warns when more than 3 overlap", () => {
    const jan1 = new Date("2027-01-01T00:00:00Z");
    const jan10 = new Date("2027-01-10T00:00:00Z");
    const jan20 = new Date("2027-01-20T00:00:00Z");

    // Back-to-back windows count as 1 concurrent
    assert.equal(
      computeMaxConcurrentSystemMessages([
        { startsAt: jan1, endsAt: jan10 },
        { startsAt: jan10, endsAt: jan20 },
      ]),
      1
    );

    const threeExisting = [
      { id: "m1", startsAt: jan1, endsAt: jan20 },
      { id: "m2", startsAt: jan1, endsAt: jan10 },
      { id: "m3", startsAt: null, endsAt: null },
    ];

    // Adding a 3rd overlapping message (when only 2 exist) -> no warning
    const thirdRes = evaluateOverlapWarningForCandidate(
      { startsAt: jan1, endsAt: jan10 },
      threeExisting.slice(0, 2)
    );
    assert.equal(thirdRes.peakConcurrent, 3);
    assert.equal(thirdRes.warning, null);

    // Adding a 4th overlapping message -> warning triggered!
    const fourthRes = evaluateOverlapWarningForCandidate(
      { startsAt: jan1, endsAt: jan10 },
      threeExisting
    );
    assert.equal(fourthRes.peakConcurrent, 4);
    assert.ok(fourthRes.warning && fourthRes.warning.includes("4"));

    // Editing one of the 3 existing messages (excluding itself) -> still 3, no warning
    const editRes = evaluateOverlapWarningForCandidate(
      { startsAt: jan1, endsAt: jan10 },
      threeExisting,
      "m2"
    );
    assert.equal(editRes.peakConcurrent, 3);
    assert.equal(editRes.warning, null);
  });

  it("returns all simultaneously active messages ordered by severity (ALERT -> WARNING -> INFO -> SUCCESS)", () => {
    const messages = [
      {
        id: "m-success",
        message: "Grand Opening!",
        tone: "SUCCESS",
        startsAt: null,
        endsAt: null,
        updatedAt: now,
      },
      {
        id: "m-alert",
        message: "Urgent maintenance!",
        tone: "ALERT",
        startsAt: new Date("2026-12-20T00:00:00Z"),
        endsAt: new Date("2026-12-21T00:00:00Z"),
        updatedAt: now,
      },
      {
        id: "m-expired",
        message: "Old notice",
        tone: "WARNING",
        startsAt: new Date("2026-12-01T00:00:00Z"),
        endsAt: new Date("2026-12-10T00:00:00Z"),
        updatedAt: now,
      },
    ];

    const active = pickActiveSystemMessages(messages, now);
    assert.deepEqual(
      active.map((m) => m.id),
      ["m-alert", "m-success"]
    );
  });
});
