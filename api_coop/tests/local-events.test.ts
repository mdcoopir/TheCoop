import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { env } from "../src/config/env.js";
import { ai } from "../src/lib/vertex.js";
import {
  AiLocalEventsProvider,
  HolidayCalendarProvider,
  SeatGeekEventsProvider,
  TicketmasterEventsProvider,
  buildUsTravelHolidayEvents,
  clearLocalEventsCaches,
  computeGregorianEasterIso,
  deduplicateLocalEvents,
  fetchLocalEventsForMarket,
  formatLocalEventsPromptBlock,
} from "../src/services/local-events.service.js";

describe("local-events.service (Holiday Calendar, AI Discovery, Ticketmaster & SeatGeek)", () => {
  it("computes accurate Gregorian Easter and 2027 U.S. + religious travel holiday windows", () => {
    assert.equal(computeGregorianEasterIso(2026), "2026-04-05");
    assert.equal(computeGregorianEasterIso(2027), "2027-03-28");
    assert.equal(computeGregorianEasterIso(2028), "2028-04-16");

    const flEvents = buildUsTravelHolidayEvents("2026-12-18", "2027-12-18", "FL");
    const names = flEvents.map((e) => e.name);
    assert.ok(names.includes("Christmas & New Year's Peak Week"));
    assert.ok(names.includes("Presidents' Day Weekend"));
    assert.ok(names.includes("Easter Holiday Weekend"));
    assert.ok(names.includes("Passover School & Family Travel Break"));
    assert.ok(names.includes("Memorial Day Weekend"));
    assert.ok(names.includes("Juneteenth Holiday Weekend"));
    assert.ok(names.includes("Independence Day (July 4th) Holiday"));
    assert.ok(names.includes("Labor Day Weekend"));
    assert.ok(names.includes("Thanksgiving Holiday Week"));

    const passover = flEvents.find((e) => e.name.includes("Passover"));
    assert.equal(passover?.startDate, "2027-04-21");
    assert.equal(passover?.endDate, "2027-04-30");
    assert.equal(passover?.impact, "HIGH"); // FL is a Passover peak destination state

    const moEvents = buildUsTravelHolidayEvents("2026-12-18", "2027-12-18", "MO");
    const moPassover = moEvents.find((e) => e.name.includes("Passover"));
    assert.equal(moPassover?.impact, "MEDIUM");
  });

  it("caches AI local event discovery per city/state and filters invalid or oversized windows", async () => {
    clearLocalEventsCaches();
    let aiCalls = 0;
    const genMock = mock.method(ai.models, "generateContent", async () => {
      aiCalls += 1;
      return {
        text: JSON.stringify({
          events: [
            {
              name: "IAAPA Expo Orlando",
              startDate: "2027-11-15",
              endDate: "2027-11-20",
              category: "CONVENTION",
              impact: "HIGH",
              venueOrArea: "Orange County Convention Center",
            },
            {
              name: "Invalid Full Season Block",
              startDate: "2027-06-01",
              endDate: "2027-08-31", // > 14 nights -> must be rejected
              category: "FESTIVAL",
              impact: "HIGH",
            },
          ],
        }),
      } as any;
    });

    try {
      const query = {
        city: "Kissimmee",
        stateProvince: "FL",
        startDate: "2026-12-18",
        endDate: "2027-12-18",
        includeAiDiscovery: true,
      };
      const first = await AiLocalEventsProvider.fetchEvents(query);
      assert.equal(first.length, 1);
      assert.equal(first[0]?.name, "IAAPA Expo Orlando");
      assert.equal(first[0]?.source, "AI_LOCAL_DISCOVERY");
      assert.equal(aiCalls, 1);

      // Second call for same market must hit 14-day city cache
      const second = await AiLocalEventsProvider.fetchEvents(query);
      assert.equal(second.length, 1);
      assert.equal(aiCalls, 1);
    } finally {
      genMock.mock.restore();
      clearLocalEventsCaches();
    }
  });

  it("parses and merges multi-night Ticketmaster and SeatGeek events when API keys are set", async () => {
    clearLocalEventsCaches();
    const origTm = env.TICKETMASTER_API_KEY;
    const origSg = env.SEATGEEK_CLIENT_ID;
    (env as any).TICKETMASTER_API_KEY = "tm_test_key";
    (env as any).SEATGEEK_CLIENT_ID = "sg_test_id";

    const fetchMock = mock.method(globalThis, "fetch", async (url: any) => {
      const u = String(url);
      if (u.includes("app.ticketmaster.com")) {
        return {
          ok: true,
          json: async () => ({
            _embedded: {
              events: [
                {
                  name: "Morgan Wallen Tour",
                  dates: { start: { localDate: "2027-06-11" } },
                  classifications: [{ segment: { name: "Music" } }],
                  _embedded: { venues: [{ name: "Camping World Stadium" }] },
                },
                {
                  name: "Morgan Wallen Tour",
                  dates: { start: { localDate: "2027-06-12" } },
                  classifications: [{ segment: { name: "Music" } }],
                  _embedded: { venues: [{ name: "Camping World Stadium" }] },
                },
              ],
            },
          }),
        } as any;
      }
      if (u.includes("api.seatgeek.com")) {
        return {
          ok: true,
          json: async () => ({
            events: [
              {
                short_title: "Orlando Magic Playoff Game",
                type: "nba",
                score: 0.86,
                datetime_local: "2027-04-22T19:00:00",
                venue: { name: "Kia Center" },
              },
              {
                short_title: "Small Local Club Show",
                type: "concert",
                score: 0.41, // below 0.65 threshold -> filtered out
                datetime_local: "2027-04-23T20:00:00",
                venue: { name: "Tiny Club" },
              },
            ],
          }),
        } as any;
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    try {
      const query = {
        city: "Orlando",
        stateProvince: "FL",
        startDate: "2027-01-01",
        endDate: "2027-12-31",
        includeAiDiscovery: false,
      };
      const combined = await fetchLocalEventsForMarket(query, [
        HolidayCalendarProvider,
        TicketmasterEventsProvider,
        SeatGeekEventsProvider,
      ]);

      const tmTour = combined.find((e) => e.name === "Morgan Wallen Tour");
      assert.ok(tmTour);
      assert.equal(tmTour?.startDate, "2027-06-11");
      assert.equal(tmTour?.endDate, "2027-06-13"); // merged 2 consecutive stadium nights
      assert.equal(tmTour?.impact, "HIGH");
      assert.equal(tmTour?.source, "TICKETMASTER");

      const sgGame = combined.find((e) => e.name === "Orlando Magic Playoff Game");
      assert.ok(sgGame);
      assert.equal(sgGame?.impact, "HIGH");
      assert.equal(sgGame?.source, "SEATGEEK");

      assert.equal(
        combined.find((e) => e.name === "Small Local Club Show"),
        undefined
      );

      const promptLines = formatLocalEventsPromptBlock(combined);
      assert.ok(promptLines.some((l) => l.includes("Morgan Wallen Tour")));
      assert.ok(promptLines.some((l) => l.includes("Passover")));
    } finally {
      fetchMock.mock.restore();
      (env as any).TICKETMASTER_API_KEY = origTm;
      (env as any).SEATGEEK_CLIENT_ID = origSg;
      clearLocalEventsCaches();
    }
  });

  it("deduplicates overlapping events across providers while keeping highest priority", () => {
    const deduped = deduplicateLocalEvents([
      {
        name: "Independence Day Fireworks",
        startDate: "2027-07-03",
        endDate: "2027-07-05",
        category: "FESTIVAL",
        impact: "MEDIUM",
        source: "AI_LOCAL_DISCOVERY",
      },
      {
        name: "Independence Day (July 4th) Holiday",
        startDate: "2027-07-02",
        endDate: "2027-07-06",
        category: "HOLIDAY",
        impact: "HIGH",
        source: "HOLIDAY_CALENDAR",
      },
      {
        name: "Branson World Series Baseball",
        startDate: "2027-07-24",
        endDate: "2027-08-01",
        category: "SPORTS",
        impact: "HIGH",
        source: "AI_LOCAL_DISCOVERY",
      },
    ]);

    assert.equal(deduped.length, 2);
    assert.equal(deduped[0]?.source, "HOLIDAY_CALENDAR");
    assert.equal(deduped[1]?.name, "Branson World Series Baseball");
  });
});
