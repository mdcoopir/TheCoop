import "./helpers/setup-env.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  expandInclusiveDateRange,
  getDayRestrictionSummary,
  matchesDateRestriction,
  validateCheckInCheckOutDateRestrictions,
  type PropertyDateRestrictionRecord,
} from "../src/services/date-restrictions.service.js";

const RULES: PropertyDateRestrictionRecord[] = [
  {
    id: "r-xmas",
    restrictedDate: "2026-12-25",
    noCheckIn: true,
    noCheckOut: true,
    repeatAnnually: true,
    label: "Christmas Day",
  },
  {
    id: "r-thanksgiving",
    restrictedDate: "2026-11-26",
    noCheckIn: true,
    noCheckOut: false,
    repeatAnnually: false,
    label: "Thanksgiving",
  },
  {
    id: "r-cleaner",
    restrictedDate: "2027-02-14",
    noCheckIn: false,
    noCheckOut: true,
    repeatAnnually: false,
    label: "Cleaner Off",
  },
];

describe("date-restrictions.service", () => {
  it("matches exact dates and annual repeating holidays across future years", () => {
    assert.equal(matchesDateRestriction("2026-12-25", RULES[0]!), true);
    assert.equal(matchesDateRestriction("2027-12-25", RULES[0]!), true);
    assert.equal(matchesDateRestriction("2026-12-24", RULES[0]!), false);

    // Non-repeating Thanksgiving only matches 2026-11-26
    assert.equal(matchesDateRestriction("2026-11-26", RULES[1]!), true);
    assert.equal(matchesDateRestriction("2027-11-26", RULES[1]!), false);
  });

  it("blocks disallowed check-in and check-out dates while allowing stays through restricted dates", () => {
    // Staying THROUGH Christmas Day (Dec 23 -> Dec 27) is allowed!
    const throughXmas = validateCheckInCheckOutDateRestrictions("2026-12-23", "2026-12-27", RULES);
    assert.equal(throughXmas.valid, true);

    // Checking IN on Christmas Day 2027 (annual repeat) is blocked
    const checkInXmas = validateCheckInCheckOutDateRestrictions("2027-12-25", "2027-12-28", RULES);
    assert.equal(checkInXmas.valid, false);
    assert.equal(checkInXmas.checkInBlocked, true);
    assert.match(checkInXmas.error ?? "", /Christmas Day/);

    // Checking OUT on Christmas Day is blocked
    const checkOutXmas = validateCheckInCheckOutDateRestrictions("2026-12-22", "2026-12-25", RULES);
    assert.equal(checkOutXmas.valid, false);
    assert.equal(checkOutXmas.checkOutBlocked, true);

    // No Check-In only (Thanksgiving): checking OUT on Thanksgiving is allowed, checking IN is blocked
    assert.equal(
      validateCheckInCheckOutDateRestrictions("2026-11-24", "2026-11-26", RULES).valid,
      true
    );
    assert.equal(
      validateCheckInCheckOutDateRestrictions("2026-11-26", "2026-11-29", RULES).valid,
      false
    );

    // No Check-Out only (Cleaner Off): checking IN on Feb 14 is allowed, checking OUT is blocked
    assert.equal(
      validateCheckInCheckOutDateRestrictions("2027-02-14", "2027-02-16", RULES).valid,
      true
    );
    assert.equal(
      validateCheckInCheckOutDateRestrictions("2027-02-12", "2027-02-14", RULES).valid,
      false
    );
  });

  it("summarizes day rules and expands inclusive date ranges up to 31 days", () => {
    const summary = getDayRestrictionSummary("2028-12-25", RULES);
    assert.deepEqual(summary, {
      noCheckIn: true,
      noCheckOut: true,
      labels: ["Christmas Day"],
    });

    assert.deepEqual(expandInclusiveDateRange("2026-12-24", "2026-12-26"), [
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
    ]);
    assert.deepEqual(expandInclusiveDateRange("2026-12-25"), ["2026-12-25"]);
    assert.equal(expandInclusiveDateRange("2026-01-01", "2026-03-01").length, 31);
  });
});
