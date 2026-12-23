import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/db/index.js";
import {
  buildMockIcalUrl,
  generatePropertyIcalFeed,
  parseIcalBookedRanges,
  parseMockIcalDatesFromUrl,
  rangesOverlap,
  syncPropertyExternalCalendarsIfStale,
  validateExternalIcalUrl,
  verifyExternalAvailabilityBeforeBooking,
} from "../src/services/external-calendar.service.js";
import { chainQuery } from "./helpers/drizzle-mock.js";

describe("external-calendar.service (Airbnb & Vrbo two-way iCal sync)", () => {
  it("parses RFC 5545 iCal feeds including DATE, datetime, folded lines, and ignores cancelled events", () => {
    const sampleIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Airbnb Inc//Hosting Calendar//EN",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20270810",
      "DTEND;VALUE=DATE:20270814",
      "SUMMARY:Reserved - John",
      " Doe",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART:20270901T150000Z",
      "DTEND:20270903T110000Z",
      "SUMMARY:Vrbo Booking",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20271005",
      "DTEND;VALUE=DATE:20271008",
      "STATUS:CANCELLED",
      "SUMMARY:Cancelled Stay",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20271101",
      "SUMMARY:Single Night Block",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const parsed = parseIcalBookedRanges(sampleIcs);
    assert.deepEqual(parsed, [
      { startDate: "2027-08-10", endDate: "2027-08-14", summary: "Reserved - JohnDoe" },
      { startDate: "2027-09-01", endDate: "2027-09-03", summary: "Vrbo Booking" },
      { startDate: "2027-11-01", endDate: "2027-11-02", summary: "Single Night Block" },
    ]);
  });

  it("checks half-open date range overlaps accurately (back-to-back checkout/checkin allowed)", () => {
    assert.equal(rangesOverlap("2027-08-10", "2027-08-14", "2027-08-14", "2027-08-18"), false);
    assert.equal(rangesOverlap("2027-08-14", "2027-08-18", "2027-08-10", "2027-08-14"), false);
    assert.equal(rangesOverlap("2027-08-10", "2027-08-14", "2027-08-13", "2027-08-16"), true);
    assert.equal(rangesOverlap("2027-08-11", "2027-08-12", "2027-08-10", "2027-08-14"), true);
  });

  it("generates RFC 5545 VMP export feed while excluding imported external blocks to prevent loops", () => {
    const ics = generatePropertyIcalFeed({
      propertyId: "prop-1",
      propertyTitle: "Red Rock Retreat",
      blocks: [
        {
          id: "blk-native",
          blockedDates: "[2027-08-10,2027-08-14)",
          reason: "BOOKED",
          externalSource: null,
        },
        {
          id: "blk-airbnb",
          blockedDates: "[2027-08-20,2027-08-24)",
          reason: "OWNER_BLOCK",
          externalSource: "AIRBNB",
        },
      ],
    });

    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /DTSTART;VALUE=DATE:20270810/);
    assert.match(ics, /DTEND;VALUE=DATE:20270814/);
    assert.match(ics, /Reserved \(Vacation Marketplace\)/);
    assert.doesNotMatch(ics, /20270820/);
  });

  it("enforces SSRF URL validation and restricts mock:// URLs to local/test environments", () => {
    assert.equal(
      validateExternalIcalUrl("https://www.airbnb.com/calendar/ical/12345.ics?s=abc", "AIRBNB", "production").valid,
      true
    );
    assert.equal(
      validateExternalIcalUrl("https://www.vrbo.com/icalendar/abc123.ics", "VRBO", "production").valid,
      true
    );
    assert.equal(
      validateExternalIcalUrl("http://www.airbnb.com/calendar/ical/12345.ics", "AIRBNB", "production").valid,
      false
    );
    assert.equal(
      validateExternalIcalUrl("https://169.254.169.254/latest/meta-data", "AIRBNB", "production").valid,
      false
    );
    assert.equal(
      validateExternalIcalUrl("https://evil.example.com/feed.ics", "AIRBNB", "production").valid,
      false
    );
    assert.equal(
      validateExternalIcalUrl("mock://airbnb", "AIRBNB", "test").valid,
      true
    );
    assert.equal(
      validateExternalIcalUrl("mock://airbnb", "AIRBNB", "production").valid,
      false
    );
  });

  it("rejects overlapping dates during live pre-booking verification against Airbnb/Vrbo iCal", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => {
      const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "DTSTART;VALUE=DATE:20270910",
        "DTEND;VALUE=DATE:20270914",
        "SUMMARY:Reserved",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");
      return new Response(ics, {
        status: 200,
        headers: { "content-type": "text/calendar" },
      });
    });
    const deleteMock = mock.method(db, "delete", () => chainQuery([]));
    const insertMock = mock.method(db, "insert", () => chainQuery([]));
    const updateMock = mock.method(db, "update", () => chainQuery([]));

    try {
      // Overlapping dates -> 409 error
      await assert.rejects(
        () =>
          verifyExternalAvailabilityBeforeBooking({
            propertyId: "prop-1",
            airbnbIcalUrl: "https://www.airbnb.com/calendar/ical/12345.ics",
            vrboIcalUrl: null,
            checkIn: "2027-09-12",
            checkOut: "2027-09-16",
          }),
        (err: any) => err?.statusCode === 409 && /Airbnb/i.test(err?.message ?? "")
      );

      // Non-overlapping dates -> passes cleanly
      const ok = await verifyExternalAvailabilityBeforeBooking({
        propertyId: "prop-1",
        airbnbIcalUrl: "https://www.airbnb.com/calendar/ical/12345.ics",
        vrboIcalUrl: null,
        checkIn: "2027-09-14",
        checkOut: "2027-09-18",
      });
      assert.equal(ok.available, true);
      assert.deepEqual(ok.checkedSources, ["AIRBNB"]);
    } finally {
      fetchMock.mock.restore();
      deleteMock.mock.restore();
      insertMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("supports custom dates in mock://airbnb and mock://vrbo URLs for live conflict testing", async () => {
    const url = buildMockIcalUrl("VRBO", [
      { startDate: "2027-12-10", endDate: "2027-12-14" },
      { startDate: "2027-12-01", endDate: "2027-12-04" },
    ]);
    assert.equal(url, "mock://vrbo?dates=2027-12-01:2027-12-04,2027-12-10:2027-12-14");
    assert.deepEqual(parseMockIcalDatesFromUrl(url), [
      { startDate: "2027-12-01", endDate: "2027-12-04" },
      { startDate: "2027-12-10", endDate: "2027-12-14" },
    ]);

    const deleteMock = mock.method(db, "delete", () => chainQuery([]));
    const insertMock = mock.method(db, "insert", () => chainQuery([]));
    try {
      await assert.rejects(
        () =>
          verifyExternalAvailabilityBeforeBooking({
            propertyId: "prop-mock-1",
            airbnbIcalUrl: null,
            vrboIcalUrl: url,
            checkIn: "2027-12-12",
            checkOut: "2027-12-15",
          }),
        (err: any) => err?.statusCode === 409 && /Vrbo/i.test(err?.message ?? "")
      );
    } finally {
      deleteMock.mock.restore();
      insertMock.mock.restore();
    }
  });

  it("syncPropertyExternalCalendarsIfStale skips fresh syncs and refreshes stale ones", async () => {
    // Fresh sync (1 minute ago) -> returns false without hitting DB
    const freshResult = await syncPropertyExternalCalendarsIfStale({
      propertyId: "prop-fresh",
      airbnbIcalUrl: "mock://airbnb",
      vrboIcalUrl: null,
      externalCalendarSyncedAt: new Date(Date.now() - 60_000),
      maxAgeMs: 5 * 60_000,
    });
    assert.equal(freshResult, false);

    // No connected feeds -> returns false
    const noFeedResult = await syncPropertyExternalCalendarsIfStale({
      propertyId: "prop-none",
      airbnbIcalUrl: null,
      vrboIcalUrl: null,
      externalCalendarSyncedAt: null,
    });
    assert.equal(noFeedResult, false);

    // Stale sync (10 minutes ago) -> refreshes and returns true
    const selectMock = mock.method(db, "select", () =>
      chainQuery([
        {
          id: "prop-stale",
          airbnbIcalUrl: "mock://airbnb",
          vrboIcalUrl: null,
        },
      ])
    );
    const deleteMock = mock.method(db, "delete", () => chainQuery([]));
    const insertMock = mock.method(db, "insert", () => chainQuery([]));
    const updateMock = mock.method(db, "update", () => chainQuery([]));
    try {
      const staleResult = await syncPropertyExternalCalendarsIfStale({
        propertyId: "prop-stale",
        airbnbIcalUrl: "mock://airbnb",
        vrboIcalUrl: null,
        externalCalendarSyncedAt: new Date(Date.now() - 10 * 60_000),
        maxAgeMs: 5 * 60_000,
      });
      assert.equal(staleResult, true);
    } finally {
      selectMock.mock.restore();
      deleteMock.mock.restore();
      insertMock.mock.restore();
      updateMock.mock.restore();
    }
  });
});
