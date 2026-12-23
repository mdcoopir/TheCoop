import "./helpers/setup-env.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COPY_STYLE_LABELS,
  extractUnitDesignator,
  generateListingCopy,
  generateListingCopyFallback,
} from "../src/services/listing-copy.service.js";

describe("listing-copy.service", () => {
  it("parses AI-generated styled headlines, sanitizes HTML descriptions, and returns nearby highlights", async () => {
    const fakeAiResponse = {
      nearbyHighlights: [
        "Cathedral Rock Trail",
        "Bell Rock Vista",
        "Uptown Sedona Galleries",
      ],
      detectedPropertyDetails: {
        propertyType: "villa",
        bedrooms: 4,
        bathrooms: 3.5,
        beds: 5,
        maxGuests: 8,
        amenities: ["pool", "hot_tub", "wifi", "invalid_amenity_should_be_stripped"],
        sourceSummary: "Zillow & Redfin listings",
        confidence: "HIGH",
      },
      headlines: [
        {
          style: "WARM_WELCOMING",
          text: "Warm Red Rock Retreat Near Cathedral Rock with Heated Pool",
        },
        {
          style: "LUXURY_BOUTIQUE",
          text: "Architectural Sedona Sanctuary · Private Pool & Canyon Views",
        },
        {
          style: "ADVENTURE_LOCAL",
          text: "Trailhead Basecamp Minutes from Bell Rock & Oak Creek",
        },
      ],
      descriptions: [
        {
          style: "WARM_WELCOMING",
          summary: "Cozy and inviting for families.",
          html: "<h2>Welcome to Sedona</h2><p>Relax by the pool.</p><script>alert(1)</script><ul><li>Heated pool</li></ul>",
        },
        {
          style: "LUXURY_BOUTIQUE",
          summary: "Refined resort-inspired getaway.",
          html: "<h2>Boutique Desert Oasis</h2><p>Designer interiors and sunset decks.</p>",
        },
        {
          style: "ADVENTURE_LOCAL",
          summary: "Ideal launchpad for hiking and dining.",
          html: "<h2>Adventure Outside Your Door</h2><p>Minutes from Cathedral Rock and Bell Rock.</p>",
        },
      ],
    };

    const result = await generateListingCopy(
      {
        addressLine1: "420 Red Canyon Ridge",
        city: "Sedona",
        stateProvince: "AZ",
        postalCode: "86336",
        propertyType: "villa",
        maxGuests: 8,
        bedrooms: 4,
        beds: 5,
        bathrooms: 3,
        amenities: ["pool", "hot_tub", "wifi"],
      },
      (async () => ({
        text: JSON.stringify(fakeAiResponse),
        candidates: [
          { groundingMetadata: { groundingChunks: [{ web: { uri: "https://zillow.com/example" } }] } },
        ],
      })) as any
    );

    assert.equal(result.extractionMode, "AI");
    assert.equal(result.webGrounded, true);
    assert.equal(result.headlines.length, 3);
    assert.equal(result.descriptions.length, 3);
    assert.deepEqual(result.nearbyHighlights, fakeAiResponse.nearbyHighlights);
    assert.equal(result.detectedPropertyDetails?.bedrooms, 4);
    assert.equal(result.detectedPropertyDetails?.bathrooms, 3.5);
    assert.equal(result.detectedPropertyDetails?.maxGuests, 8);
    assert.deepEqual(result.detectedPropertyDetails?.amenities, ["pool", "hot_tub", "wifi"]);
    assert.equal(result.detectedPropertyDetails?.webGrounded, true);
    assert.equal(result.headlines[0]?.styleLabel, COPY_STYLE_LABELS.WARM_WELCOMING);
    assert.equal(result.descriptions[0]?.html.includes("<script>"), false);
    assert.equal(result.descriptions[0]?.html.includes("<h2>Welcome to Sedona</h2>"), true);
  });

  it("falls back gracefully with 3 styled options when Vertex AI is unavailable", async () => {
    const result = await generateListingCopy(
      {
        city: "Aspen",
        stateProvince: "CO",
        propertyType: "cabin",
        maxGuests: 6,
        bedrooms: 3,
        bathrooms: 2,
        amenities: ["hot_tub", "wifi"],
        extraNotes: "Walkable to gondola and downtown cafes.",
      },
      (async () => {
        throw new Error("Vertex AI unavailable in unit test");
      }) as any
    );

    assert.equal(result.extractionMode, "FALLBACK");
    assert.equal(result.headlines.length, 3);
    assert.equal(result.descriptions.length, 3);
    assert.ok(result.nearbyHighlights.length > 0);
    assert.ok(result.headlines[0]?.text.includes("Aspen"));
    assert.ok(result.descriptions[0]?.html.includes("Walkable to gondola"));
  });

  it("places the host's preferred style first in fallback and target selection", () => {
    const result = generateListingCopyFallback({
      city: "Charleston",
      stateProvince: "SC",
      preferredStyle: "SHORT_PUNCHY",
      amenities: ["wifi", "kitchen"],
    });

    assert.equal(result.headlines[0]?.style, "SHORT_PUNCHY");
    assert.equal(result.headlines[0]?.styleLabel, COPY_STYLE_LABELS.SHORT_PUNCHY);
    assert.equal(result.descriptions[0]?.style, "SHORT_PUNCHY");
    assert.equal(result.headlines.length, 3);
    assert.equal(result.descriptions.length, 3);
  });

  it("extracts unit designators and enforces exact-unit matching without defaulting to 2BR/2BA when capacity is not yet entered", async () => {
    assert.deepEqual(extractUnitDesignator("257 Clubhouse Dr #13"), {
      raw: "#13",
      number: "13",
    });
    assert.deepEqual(extractUnitDesignator("257 Clubhouse Dr Unit 13"), {
      raw: "Unit 13",
      number: "13",
    });
    assert.equal(extractUnitDesignator("2546 Renshaw St"), null);

    let capturedPrompt = "";
    let capturedThinkingBudget: number | undefined;

    const result = await generateListingCopy(
      {
        addressLine1: "257 Clubhouse Dr #13",
        city: "Branson",
        stateProvince: "MO",
        postalCode: "65616",
        propertyType: null,
        bedrooms: null,
        bathrooms: null,
        beds: null,
        maxGuests: null,
        amenities: [],
      },
      (async (req: any) => {
        capturedPrompt = String(req.contents ?? "");
        capturedThinkingBudget = req.config?.thinkingConfig?.thinkingBudget;
        return {
          text: JSON.stringify({
            nearbyHighlights: ["Pointe Royale Golf Course", "Table Rock Lake", "Branson Strip"],
            detectedPropertyDetails: {
              propertyType: "condo",
              bedrooms: 1,
              bathrooms: 1,
              beds: 2,
              maxGuests: 4,
              amenities: ["wifi", "pool", "kitchen", "ac", "free_parking"],
              sourceSummary: "Redfin & Zillow (Unit 13)",
              confidence: "HIGH",
            },
            headlines: [
              { style: "WARM_WELCOMING", text: "Cozy 1BR Pointe Royale Condo Near Table Rock Lake" },
              { style: "LUXURY_BOUTIQUE", text: "Refined 1-Bedroom Branson Golf Resort Retreat" },
              { style: "ADVENTURE_LOCAL", text: "Branson Golf & Lake Getaway · 1BR Resort Condo" },
            ],
            descriptions: [
              {
                style: "WARM_WELCOMING",
                summary: "Inviting 1BR condo near golf and Table Rock Lake.",
                html: "<h2>Welcome to Branson</h2><p>Relax in this cozy 1-bedroom, 1-bath condo at Pointe Royale.</p>",
              },
              {
                style: "LUXURY_BOUTIQUE",
                summary: "Boutique golf resort stay.",
                html: "<h2>Boutique Retreat</h2><p>Unwind after exploring Table Rock Lake and Branson shows.</p>",
              },
              {
                style: "ADVENTURE_LOCAL",
                summary: "Close to lakes, trails, and entertainment.",
                html: "<h2>Explore Branson</h2><p>Minutes from Table Rock Lake, golf, and dining.</p>",
              },
            ],
          }),
          candidates: [
            { groundingMetadata: { groundingChunks: [{ web: { uri: "https://redfin.com/unit-13" } }] } },
          ],
        };
      }) as any
    );

    assert.ok(capturedPrompt.includes("NOT YET ENTERED BY HOST"));
    assert.ok(capturedPrompt.includes('EXACT UNIT MATCHING RULE (CRITICAL)'));
    assert.ok(capturedPrompt.includes('"Unit 13"'));
    assert.equal(capturedThinkingBudget, 512);
    assert.equal(result.detectedPropertyDetails?.bedrooms, 1);
    assert.equal(result.detectedPropertyDetails?.bathrooms, 1);
  });
});
