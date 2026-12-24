import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { env } from "../src/config/env.js";
import {
  importListingByAddress,
  importListingFromPastedText,
  importListingFromUrl,
  parseListingHtml,
  validateImportListingUrl,
  validateSafePhotoImportUrl,
} from "../src/services/listing-import.service.js";

describe("listing-import.service (Vrbo, Airbnb, Zillow)", () => {
  it("validates official Vrbo, Airbnb, and Zillow URLs and blocks SSRF/other domains", () => {
    const vrbo = validateImportListingUrl("https://www.vrbo.com/123456");
    assert.equal(vrbo.valid, true);
    if (vrbo.valid) assert.equal(vrbo.source, "VRBO");

    const airbnb = validateImportListingUrl("https://www.airbnb.com/rooms/987654321");
    assert.equal(airbnb.valid, true);
    if (airbnb.valid) assert.equal(airbnb.source, "AIRBNB");

    const zillow = validateImportListingUrl("https://www.zillow.com/homedetails/123-main-st/1_zpid/");
    assert.equal(zillow.valid, true);
    if (zillow.valid) assert.equal(zillow.source, "ZILLOW");

    assert.equal(validateImportListingUrl("https://example.com/listing").valid, false);
    assert.equal(validateImportListingUrl("http://www.vrbo.com/123").valid, false);
    assert.equal(validateImportListingUrl("https://127.0.0.1/listing").valid, false);

    // Mock URLs allowed in test, blocked in production
    const prev = env.APP_ENV;
    try {
      (env as any).APP_ENV = "test";
      assert.equal(validateImportListingUrl("mock://zillow/aspen-cabin").valid, true);
      (env as any).APP_ENV = "production";
      assert.equal(validateImportListingUrl("mock://zillow/aspen-cabin").valid, false);
    } finally {
      (env as any).APP_ENV = prev;
    }
  });

  it("blocks private/metadata IPs on remote photo import URLs", () => {
    assert.equal(validateSafePhotoImportUrl("https://images.unsplash.com/photo-1.jpg").valid, true);
    assert.equal(validateSafePhotoImportUrl("http://images.unsplash.com/photo-1.jpg").valid, false);
    assert.equal(validateSafePhotoImportUrl("https://169.254.169.254/latest/meta-data").valid, false);
    assert.equal(validateSafePhotoImportUrl("https://10.0.0.5/pic.jpg").valid, false);
    assert.equal(validateSafePhotoImportUrl("https://localhost/pic.jpg").valid, false);
  });

  it("parses JSON-LD and OpenGraph metadata into structured draft fields and rich HTML", () => {
    const html = `<!doctype html><html><head>
      <meta property="og:image" content="https://cdn.example.com/hero.jpg" />
      <script type="application/ld+json">{
        "@context": "https://schema.org",
        "@type": "VacationRental",
        "name": "Sunny Scottsdale Pool Villa",
        "description": "Enjoy a private heated pool, full kitchen, fast Wi-Fi, and shaded patio near Old Town Scottsdale.",
        "numberOfBedrooms": 4,
        "numberOfBathroomsTotal": 3.5,
        "occupancy": { "maxValue": 8 },
        "offers": { "price": 425 },
        "address": {
          "streetAddress": "500 Desert Sun Dr",
          "addressLocality": "Scottsdale",
          "addressRegion": "AZ",
          "postalCode": "85251",
          "addressCountry": "US"
        },
        "geo": { "latitude": 33.4942, "longitude": -111.9261 },
        "image": [
          "https://cdn.example.com/pool.jpg",
          "https://cdn.example.com/kitchen.jpg"
        ]
      }</script>
    </head><body></body></html>`;

    const parsed = parseListingHtml(html, "VRBO", "https://www.vrbo.com/12345");
    assert.equal(parsed.blockedBySite, false);
    assert.equal(parsed.draft.title, "Sunny Scottsdale Pool Villa");
    assert.equal(parsed.draft.city, "Scottsdale");
    assert.equal(parsed.draft.stateProvince, "AZ");
    assert.equal(parsed.draft.postalCode, "85251");
    assert.equal(parsed.draft.bedrooms, 4);
    assert.equal(parsed.draft.bathrooms, 3.5);
    assert.equal(parsed.draft.maxGuests, 8);
    assert.equal(parsed.draft.nightlyRateDollars, 425);
    assert.equal(parsed.draft.propertyType, "villa");
    assert.ok(parsed.draft.amenities.includes("pool"));
    assert.ok(parsed.draft.amenities.includes("wifi"));
    assert.ok(parsed.draft.descriptionHtml?.includes("<h2>Sunny Scottsdale Pool Villa</h2>"));
    assert.deepEqual(parsed.draft.photoUrls, [
      "https://cdn.example.com/pool.jpg",
      "https://cdn.example.com/kitchen.jpg",
      "https://cdn.example.com/hero.jpg",
    ]);
  });

  it("detects anti-bot/CAPTCHA challenge pages cleanly without bypassing", () => {
    const html = `<html><body><div id="px-captcha">Please verify you are a human</div></body></html>`;
    const parsed = parseListingHtml(html, "ZILLOW", "https://www.zillow.com/homedetails/1/");
    assert.equal(parsed.blockedBySite, true);
    assert.ok(parsed.warnings.length > 0);
  });

  it("returns mock samples in test mode and parses pasted listing text via fallback", async () => {
    const prev = env.APP_ENV;
    try {
      (env as any).APP_ENV = "test";
      const mockRes = await importListingFromUrl("mock://vrbo/sedona-retreat");
      assert.equal(mockRes.extractionMode, "MOCK");
      assert.equal(mockRes.draft.city, "Sedona");
      assert.ok(mockRes.draft.photoUrls.length >= 2);
    } finally {
      (env as any).APP_ENV = prev;
    }

    const textRes = await importListingFromPastedText({
      source: "AIRBNB",
      rawText:
        "Cozy Flagstaff Pine Cabin\n3 bedrooms, 2.5 baths, sleeps 6 guests in Flagstaff, AZ 86001. Includes hot tub, full kitchen, fast Wi-Fi, and pet-friendly yard for $260/night.",
      photoUrls: ["https://cdn.example.com/cabin1.jpg", "http://insecure.example.com/bad.jpg"],
      generateContent: (async () => {
        throw new Error("Vertex AI disabled in unit test");
      }) as any,
    });

    assert.equal(textRes.extractionMode, "TEXT_FALLBACK");
    assert.equal(textRes.draft.title, "Cozy Flagstaff Pine Cabin");
    assert.equal(textRes.draft.city, "Flagstaff");
    assert.equal(textRes.draft.stateProvince, "AZ");
    assert.equal(textRes.draft.bedrooms, 3);
    assert.equal(textRes.draft.bathrooms, 2.5);
    assert.equal(textRes.draft.maxGuests, 6);
    assert.equal(textRes.draft.nightlyRateDollars, 260);
    assert.deepEqual(textRes.draft.photoUrls, ["https://cdn.example.com/cabin1.jpg"]);
  });

  it("imports Vrbo, Airbnb, and Zillow details by property address", async () => {
    const prev = env.APP_ENV;
    try {
      (env as any).APP_ENV = "test";
      const vrboByAddr = await importListingByAddress({
        source: "VRBO",
        address: "101 Demo Red Rock Way, Sedona, AZ 86336",
      });
      assert.equal(vrboByAddr.draft.source, "VRBO");
      assert.equal(vrboByAddr.draft.city, "Sedona");
      assert.equal(vrboByAddr.draft.stateProvince, "AZ");
      assert.ok(vrboByAddr.draft.photoUrls.length >= 1);

      const zillowByAddr = await importListingByAddress({
        source: "ZILLOW",
        address: "715 Maroon Creek Rd, Aspen, CO 81611",
        fetchImpl: (async () => new Response("blocked", { status: 403 })) as any,
      });
      assert.equal(zillowByAddr.draft.source, "ZILLOW");
      assert.equal(zillowByAddr.draft.addressLine1, "715 Maroon Creek Rd");
      assert.equal(zillowByAddr.draft.city, "Aspen");
      assert.equal(zillowByAddr.draft.stateProvince, "CO");
    } finally {
      (env as any).APP_ENV = prev;
    }
  });

  it("returns curated Vrbo, Airbnb, and Zillow mock data for 257 Clubhouse Dr. #13 Branson, Mo 65616", async () => {
    const prev = env.APP_ENV;
    try {
      (env as any).APP_ENV = "test";

      // Test both exact user formatting (without comma before Branson) and standard form formatting
      const vrboRes = await importListingByAddress({
        source: "VRBO",
        address: "257 Clubhouse Dr. #13 Branson, Mo 65616",
      });
      assert.equal(vrboRes.extractionMode, "ADDRESS_MOCK");
      assert.equal(vrboRes.warnings.length, 0);
      assert.equal(vrboRes.draft.source, "VRBO");
      assert.equal(vrboRes.draft.addressLine1, "257 Clubhouse Dr. #13");
      assert.equal(vrboRes.draft.city, "Branson");
      assert.equal(vrboRes.draft.stateProvince, "MO");
      assert.equal(vrboRes.draft.postalCode, "65616");
      assert.equal(vrboRes.draft.propertyType, "condo");
      assert.equal(vrboRes.draft.bedrooms, 1);
      assert.equal(vrboRes.draft.bathrooms, 1);
      assert.equal(vrboRes.draft.maxGuests, 4);
      assert.equal(vrboRes.draft.bedConfigurations?.length, 2);
      assert.ok(vrboRes.draft.photoUrls.length >= 3);

      const airbnbRes = await importListingByAddress({
        source: "AIRBNB",
        address: "257 Clubhouse Dr. #13, Branson, MO 65616",
      });
      assert.equal(airbnbRes.extractionMode, "ADDRESS_MOCK");
      assert.equal(airbnbRes.warnings.length, 0);
      assert.equal(airbnbRes.draft.source, "AIRBNB");
      assert.equal(airbnbRes.draft.city, "Branson");
      assert.equal(airbnbRes.draft.bedrooms, 1);
      assert.equal(airbnbRes.draft.bathrooms, 1);
      assert.equal(airbnbRes.draft.maxGuests, 4);
      assert.equal(airbnbRes.draft.bedConfigurations?.length, 2);

      const zillowRes = await importListingByAddress({
        source: "ZILLOW",
        address: "257 Clubhouse Drive Unit 13, Branson, Missouri 65616",
      });
      assert.equal(zillowRes.extractionMode, "ADDRESS_MOCK");
      assert.equal(zillowRes.warnings.length, 0);
      assert.equal(zillowRes.draft.source, "ZILLOW");
      assert.equal(zillowRes.draft.city, "Branson");
      assert.equal(zillowRes.draft.bedrooms, 1);
      assert.equal(zillowRes.draft.bathrooms, 1);
      assert.equal(zillowRes.draft.maxGuests, 4);
      assert.equal(zillowRes.draft.bedConfigurations?.length, 2);

      // Also verify mock:// URL samples for Branson #13
      const mockUrlRes = await importListingFromUrl("mock://airbnb/branson-clubhouse-13");
      assert.equal(mockUrlRes.extractionMode, "MOCK");
      assert.equal(mockUrlRes.draft.addressLine1, "257 Clubhouse Dr. #13");
      assert.equal(mockUrlRes.draft.city, "Branson");
      assert.equal(mockUrlRes.draft.stateProvince, "MO");
      assert.equal(mockUrlRes.draft.postalCode, "65616");
      assert.equal(mockUrlRes.draft.bedrooms, 1);
      assert.equal(mockUrlRes.draft.bathrooms, 1);
    } finally {
      (env as any).APP_ENV = prev;
    }
  });

  it("accurately parses Airbnb HTML & pasted text without confusing beds with bedrooms", async () => {
    const airbnbHtml = `<!doctype html><html><head>
      <title>Golf-View Condo - Condos for Rent in Branson, Missouri - Airbnb</title>
      <meta property="og:title" content="Golf-View Condo · ★4.96 · 1 bedroom · 2 beds · 1 private bath" />
      <meta property="og:description" content="4 guests · 1 bedroom · 2 beds · 1 private bath. Cozy Branson retreat with Wi-Fi and pool." />
      <script id="data-deferred-state" type="application/json">{"personCapacity":4,"bedrooms":1,"beds":2,"bathrooms":1}</script>
    </head><body></body></html>`;

    const parsedHtml = parseListingHtml(
      airbnbHtml,
      "AIRBNB",
      "https://www.airbnb.com/rooms/123456789"
    );
    assert.equal(parsedHtml.draft.bedrooms, 1);
    assert.equal(parsedHtml.draft.bathrooms, 1);
    assert.equal(parsedHtml.draft.beds, 2);
    assert.equal(parsedHtml.draft.maxGuests, 4);

    // Ensure "Studio · 2 beds · 1.5 shared baths" is 0 bedrooms, 1.5 baths (never 2 bedrooms!)
    const studioTextRes = await importListingFromPastedText({
      source: "AIRBNB",
      rawText:
        "Downtown Loft\nStudio · 2 beds · 1.5 shared baths · 4 guests in Austin, TX 78701. Fast Wi-Fi.",
      generateContent: (async () => {
        throw new Error("Vertex AI disabled in unit test");
      }) as any,
    });
    assert.equal(studioTextRes.draft.bedrooms, 0);
    assert.equal(studioTextRes.draft.bathrooms, 1.5);
    assert.equal(studioTextRes.draft.beds, 2);
    assert.equal(studioTextRes.draft.maxGuests, 4);
  });
});
