import "./helpers/setup-env.js";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_VACATION_EXPERIENCES,
  US_VACATION_EXPERIENCES,
  calculateAgeFromBirthDate,
  recommendDefaultExperiencesForUser,
  resolveEffectiveUserExperiences,
  resolveUsRegion,
  sanitizeExperienceSlugs,
  suggestExperiencesForProperty,
} from "../src/services/vacation-experiences.js";

describe("U.S. national vacation experiences catalog & recommendation engine", () => {
  it("defines a broad U.S. national catalog with unique slugs and enforces max 7 selections", () => {
    assert.ok(US_VACATION_EXPERIENCES.length >= 25);
    const slugs = US_VACATION_EXPERIENCES.map((e) => e.slug);
    assert.equal(new Set(slugs).size, slugs.length);

    const sanitized = sanitizeExperienceSlugs([
      "beachfront-coastal",
      "BEACHFRONT-COASTAL",
      "invalid-slug-xyz",
      "mountain-cabins",
      "ski-snowboard",
      "national-parks",
      "desert-stargazing",
      "lakefront-boating",
      "wine-country",
      "golf-resorts",
      "historic-cities",
    ]);
    assert.equal(sanitized.length, MAX_VACATION_EXPERIENCES);
    assert.deepEqual(sanitized, [
      "beachfront-coastal",
      "mountain-cabins",
      "ski-snowboard",
      "national-parks",
      "desert-stargazing",
      "lakefront-boating",
      "wine-country",
    ]);
  });

  it("suggests relevant location-based experiences (max 7) for U.S. property locations", () => {
    const sedona = suggestExperiencesForProperty({
      city: "Sedona",
      stateProvince: "AZ",
      propertyType: "entire_home",
      amenities: ["pool", "hot_tub"],
    });
    assert.equal(sedona.length, MAX_VACATION_EXPERIENCES);
    assert.ok(sedona.some((s) => s.slug === "canyon-red-rocks"));
    assert.ok(sedona.some((s) => s.slug === "desert-stargazing"));

    const miami = suggestExperiencesForProperty({
      city: "Miami Beach",
      stateProvince: "FL",
      propertyType: "villa",
      amenities: ["pool", "ac"],
    });
    assert.equal(miami.length, MAX_VACATION_EXPERIENCES);
    assert.equal(miami[0]?.slug, "beachfront-coastal");

    const aspen = suggestExperiencesForProperty({
      city: "Aspen",
      stateProvince: "Colorado",
      propertyType: "cabin",
      amenities: ["hot_tub"],
    });
    assert.equal(aspen.length, MAX_VACATION_EXPERIENCES);
    assert.ok(
      aspen.slice(0, 3).some((s) => s.slug === "ski-snowboard"),
      "Aspen should strongly suggest ski-snowboard"
    );

    const napa = suggestExperiencesForProperty({
      city: "Napa",
      stateProvince: "CA",
      propertyType: "entire_home",
    });
    assert.ok(napa.slice(0, 3).some((s) => s.slug === "wine-country"));

    const branson = suggestExperiencesForProperty({
      city: "Branson",
      stateProvince: "MO",
      propertyType: "condo",
      amenities: ["pool", "free_parking"],
    });
    assert.ok(
      branson.some((s) => s.slug === "watersports-boating"),
      "Branson condo should suggest watersports-boating even when not lakefront"
    );
  });

  it("resolves U.S. regions from state codes, full names, and ZIP prefixes", () => {
    assert.equal(resolveUsRegion("AZ"), "SOUTHWEST");
    assert.equal(resolveUsRegion("Massachusetts"), "NORTHEAST");
    assert.equal(resolveUsRegion(null, "60601"), "MIDWEST");
    assert.equal(resolveUsRegion(null, "96815"), "NON_CONTIGUOUS");
    assert.equal(resolveUsRegion(null, "85251"), "SOUTHWEST");
  });

  it("defaults customer top 7 experiences based on age and home address", () => {
    const youngDenver = recommendDefaultExperiencesForUser({
      age: 24,
      city: "Denver",
      stateProvince: "CO",
    });
    assert.equal(youngDenver.slugs.length, MAX_VACATION_EXPERIENCES);
    assert.equal(youngDenver.source, "AGE_AND_LOCATION");
    assert.equal(youngDenver.ageBracket, "young_adult");
    assert.equal(youngDenver.homeRegion, "MOUNTAIN_WEST");
    assert.ok(
      youngDenver.slugs.includes("ski-snowboard") ||
        youngDenver.slugs.includes("adventure-hiking")
    );

    const seniorBoston = recommendDefaultExperiencesForUser({
      age: 70,
      city: "Boston",
      stateProvince: "MA",
    });
    assert.equal(seniorBoston.slugs.length, MAX_VACATION_EXPERIENCES);
    assert.equal(seniorBoston.source, "AGE_AND_LOCATION");
    assert.equal(seniorBoston.ageBracket, "senior");
    assert.equal(seniorBoston.homeRegion, "NORTHEAST");
    assert.ok(seniorBoston.slugs.includes("coastal-new-england"));
    assert.ok(seniorBoston.slugs.includes("historic-cities"));
    assert.notDeepEqual(youngDenver.slugs, seniorBoston.slugs);

    const national = recommendDefaultExperiencesForUser({});
    assert.equal(national.slugs.length, MAX_VACATION_EXPERIENCES);
    assert.equal(national.source, "NATIONAL_DEFAULT");
  });

  it("prefers saved custom customer experiences and falls back to age/address defaults when null", () => {
    const defaulted = resolveEffectiveUserExperiences({
      age: 38,
      city: "Chicago",
      stateProvince: "IL",
      vacationExperiences: null,
    });
    assert.equal(defaulted.isCustomized, false);
    assert.equal(defaulted.slugs.length, MAX_VACATION_EXPERIENCES);

    const customized = resolveEffectiveUserExperiences({
      age: 38,
      city: "Chicago",
      stateProvince: "IL",
      vacationExperiences: ["wine-country", "golf-resorts"],
    });
    assert.equal(customized.isCustomized, true);
    assert.deepEqual(customized.slugs, ["wine-country", "golf-resorts"]);
  });

  it("calculates exact age from YYYY-MM-DD birth dates including before/after birthday", () => {
    const refDate = new Date("2026-12-16T00:00:00Z");
    assert.equal(calculateAgeFromBirthDate("1990-12-16", refDate), 36);
    assert.equal(calculateAgeFromBirthDate("1990-12-17", refDate), 35);
    assert.equal(calculateAgeFromBirthDate("1990-01-01", refDate), 36);
    assert.equal(calculateAgeFromBirthDate("2026-02-30", refDate), null);
    assert.equal(calculateAgeFromBirthDate("invalid", refDate), null);
  });
});
