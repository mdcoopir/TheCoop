import "./helpers/setup-env.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COPY_STYLE_LABELS,
  discoverWebPhotosFromGroundingChunks,
  extractUnitDesignator,
  fetchGoogleStreetViewPhotoForAddress,
  generateListingCopy,
  generateListingCopyFallback,
  verifyGeminiPhotoCandidates,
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

  it("discovers verified public web photos from grounding chunks while skipping logos and bot-blocked pages", async () => {
    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      const method = (init?.method ?? "GET").toUpperCase();

      if (target === "https://www.redfin.com/MO/Branson/257-Clubhouse-Dr-65616/unit-13" && method === "GET") {
        return new Response(
          `<html><head>
            <meta property="og:image" content="https://ssl.cdn-redfin.com/photo/condo-front.jpg" />
            <meta name="twitter:image" content="https://ssl.cdn-redfin.com/assets/logo.png" />
            <script type="application/ld+json">{"@type":"Residence","image":["https://ssl.cdn-redfin.com/photo/living-room.webp","https://ssl.cdn-redfin.com/icon.svg"]}</script>
          </head><body>Unit 13 condo</body></html>`,
          { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      }

      if (target === "https://www.zillow.com/homedetails/blocked" && method === "GET") {
        return new Response(
          `<html><head><title>Access to this page has been denied</title><meta property="og:image" content="https://photos.zillowstatic.com/should-skip.jpg" /></head><body>Press &amp; Hold to verify you are human</body></html>`,
          { status: 200, headers: { "Content-Type": "text/html" } }
        );
      }

      if (target === "https://ssl.cdn-redfin.com/photo/condo-front.jpg" && method === "HEAD") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg" } });
      }
      if (target === "https://ssl.cdn-redfin.com/photo/living-room.webp" && method === "HEAD") {
        return new Response(null, { status: 200, headers: { "Content-Type": "image/webp" } });
      }

      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const photos = await discoverWebPhotosFromGroundingChunks(
      [
        { web: { uri: "https://www.redfin.com/MO/Branson/257-Clubhouse-Dr-65616/unit-13", title: "Redfin" } },
        { web: { uri: "https://www.zillow.com/homedetails/blocked", title: "Zillow" } },
      ],
      fakeFetch
    );

    assert.equal(photos.length, 2);
    const urls = photos.map((p) => p.url).sort();
    assert.deepEqual(urls, [
      "https://ssl.cdn-redfin.com/photo/condo-front.jpg",
      "https://ssl.cdn-redfin.com/photo/living-room.webp",
    ]);
    assert.ok(photos.every((p) => p.sourceType === "WEB_LISTING" && p.sourceLabel === "Redfin"));
  });

  it("fetches a Google Street View exterior photo without exposing the API key and strips unit numbers", async () => {
    const requestedUrls: string[] = [];
    const fakeJpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

    const fakeFetch = (async (url: string | URL) => {
      const target = String(url);
      requestedUrls.push(target);
      if (target.includes("/streetview/metadata?")) {
        return new Response(JSON.stringify({ status: "OK" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (target.includes("/streetview?")) {
        return new Response(fakeJpegBytes, {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const photo = await fetchGoogleStreetViewPhotoForAddress(
      {
        addressLine1: "257 Clubhouse Dr #13",
        city: "Branson",
        stateProvince: "MO",
        postalCode: "65616",
        countryCode: "US",
      },
      fakeFetch,
      "super-secret-maps-key"
    );

    assert.ok(photo);
    assert.equal(photo.sourceType, "STREET_VIEW");
    assert.equal(photo.sourceLabel, "Google Street View (Exterior)");
    assert.ok(photo.url.startsWith("streetview://"));
    assert.ok(photo.previewUrl.startsWith("data:image/jpeg;base64,"));
    assert.equal(photo.url.includes("super-secret-maps-key"), false);
    assert.equal(photo.previewUrl.includes("super-secret-maps-key"), false);
    assert.equal(decodeURIComponent(photo.url.slice("streetview://".length)).includes("#13"), false);
    assert.equal(requestedUrls.length, 2);

    // Returns null gracefully when API key is missing
    const noKeyResult = await fetchGoogleStreetViewPhotoForAddress(
      { addressLine1: "257 Clubhouse Dr #13", city: "Branson", stateProvince: "MO" },
      fakeFetch,
      undefined
    );
    assert.equal(noKeyResult, null);
  });

  it("verifies Gemini-returned photoUrls including CDNs that reject HEAD with 405 and accept ranged GET", async () => {
    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      const target = String(url);
      const method = (init?.method ?? "GET").toUpperCase();

      if (target === "https://photos.zillowstatic.com/fp/unit13-living.jpg") {
        if (method === "HEAD") {
          return new Response(null, { status: 405 });
        }
        return new Response(new Uint8Array(512), {
          status: 206,
          headers: { "Content-Type": "image/jpeg", "Content-Length": "512" },
        });
      }
      if (target === "https://a0.muscache.com/im/pictures/broken-404.jpg") {
        return new Response(null, { status: 404 });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const verified = await verifyGeminiPhotoCandidates(
      [
        {
          url: "https://photos.zillowstatic.com/fp/unit13-living.jpg",
          sourceLabel: "Zillow",
          caption: "Living room",
        },
        {
          url: "https://a0.muscache.com/im/pictures/broken-404.jpg",
          sourceLabel: "Airbnb",
        },
        "https://example.com/site-logo.png",
      ],
      fakeFetch
    );

    assert.equal(verified.length, 1);
    assert.equal(verified[0]?.url, "https://photos.zillowstatic.com/fp/unit13-living.jpg");
    assert.equal(verified[0]?.sourceLabel, "Zillow");
    assert.equal(verified[0]?.caption, "Living room");

    // Enforces max 10 discovered photos cap
    const alwaysOkFetch = (async () =>
      new Response(null, { status: 200, headers: { "Content-Type": "image/jpeg" } })) as typeof fetch;
    const fifteenUrls = Array.from(
      { length: 15 },
      (_, i) => `https://photos.zillowstatic.com/fp/photo-${i + 1}.jpg`
    );
    const capped = await verifyGeminiPhotoCandidates(fifteenUrls, alwaysOkFetch);
    assert.equal(capped.length, 10);
  });
});
