import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BED_TYPE_CATALOG,
  bedConfigurationItemSchema,
  summarizeBedConfigurations,
} from "../src/services/bed-configurations.service.js";
import {
  extractBedConfigurationsFromText,
  parseListingHtml,
} from "../src/services/listing-import.service.js";

describe("bed-configurations.service", () => {
  it("exposes a full catalog of bed types from couch to king and bunk beds", () => {
    const types = new Set(BED_TYPE_CATALOG.map((b) => b.type));
    assert.ok(types.has("KING"));
    assert.ok(types.has("CALIFORNIA_KING"));
    assert.ok(types.has("QUEEN"));
    assert.ok(types.has("BUNK_TWIN_OVER_TWIN"));
    assert.ok(types.has("BUNK_TWIN_OVER_FULL"));
    assert.ok(types.has("BUNK_FULL_OVER_FULL"));
    assert.ok(types.has("SOFA_BED"));
    assert.ok(types.has("COUCH"));
    assert.ok(types.has("CRIB"));
  });

  it("calculates Total Beds and Max Guests from per-bed quantities and sleep capacities", () => {
    const summary = summarizeBedConfigurations([
      { bedType: "KING", quantity: 1, sleepCapacity: 2, roomLabel: "Primary Bedroom" },
      { bedType: "BUNK_TWIN_OVER_FULL", quantity: 2, sleepCapacity: 3, roomLabel: "Bunk Room" },
      { bedType: "COUCH", quantity: 1, sleepCapacity: 1, roomLabel: "Living Room" },
    ]);

    assert.deepEqual(summary, {
      totalBeds: 4, // 1 + 2 + 1
      maxGuests: 9, // (1*2) + (2*3) + (1*1)
    });

    assert.equal(summarizeBedConfigurations([]), null);
    assert.equal(summarizeBedConfigurations(null), null);
  });

  it("validates bed configuration items with Zod", () => {
    const valid = bedConfigurationItemSchema.safeParse({
      bedType: "BUNK_FULL_OVER_FULL",
      quantity: 1,
      sleepCapacity: 4,
      roomLabel: "Kids Loft",
    });
    assert.equal(valid.success, true);

    const invalidType = bedConfigurationItemSchema.safeParse({
      bedType: "HAMMOCK",
      quantity: 1,
      sleepCapacity: 1,
    });
    assert.equal(invalidType.success, false);
  });

  it("extracts room-by-room bed breakdowns from Airbnb Where you'll sleep text and HTML", () => {
    const airbnbText = [
      "Where you'll sleep",
      "Bedroom 1",
      "1 California King bed, 1 crib",
      "Bedroom 2",
      "2 twin-over-full bunk beds",
      "Living room: 1 sofa bed, 1 couch",
    ].join("\n");

    const parsed = extractBedConfigurationsFromText(airbnbText);
    assert.equal(parsed.length, 5);
    assert.deepEqual(
      parsed.map((b) => ({
        roomLabel: b.roomLabel,
        bedType: b.bedType,
        quantity: b.quantity,
        sleepCapacity: b.sleepCapacity,
      })),
      [
        { roomLabel: "Bedroom 1", bedType: "CALIFORNIA_KING", quantity: 1, sleepCapacity: 2 },
        { roomLabel: "Bedroom 1", bedType: "CRIB", quantity: 1, sleepCapacity: 1 },
        { roomLabel: "Bedroom 2", bedType: "BUNK_TWIN_OVER_FULL", quantity: 2, sleepCapacity: 3 },
        { roomLabel: "Living room", bedType: "SOFA_BED", quantity: 1, sleepCapacity: 2 },
        { roomLabel: "Living room", bedType: "COUCH", quantity: 1, sleepCapacity: 1 },
      ]
    );
    assert.deepEqual(summarizeBedConfigurations(parsed), { totalBeds: 6, maxGuests: 12 });

    // Embedded Airbnb arrangementDetails JSON in HTML
    const fakeAirbnbHtml = `
      <html>
        <head><meta property="og:title" content="Sedona Retreat - Airbnb" /></head>
        <body>
          <script>
            {"arrangementDetails":[{"title":"Bedroom 1","subtitle":"1 king bed"},{"title":"Living room","subtitle":"1 sofa bed"}]}
          </script>
        </body>
      </html>
    `;
    const htmlParsed = parseListingHtml(
      fakeAirbnbHtml,
      "AIRBNB",
      "https://www.airbnb.com/rooms/123456"
    );
    assert.equal(htmlParsed.draft.bedConfigurations?.length, 2);
    assert.equal(htmlParsed.draft.bedConfigurations?.[0]?.roomLabel, "Bedroom 1");
    assert.equal(htmlParsed.draft.bedConfigurations?.[0]?.bedType, "KING");
    assert.equal(htmlParsed.draft.bedConfigurations?.[1]?.roomLabel, "Living room");
    assert.equal(htmlParsed.draft.bedConfigurations?.[1]?.bedType, "SOFA_BED");
    assert.equal(htmlParsed.draft.beds, 2);
    assert.equal(htmlParsed.draft.maxGuests, 4);
  });
});
