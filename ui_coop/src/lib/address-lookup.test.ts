import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatFullStreetAddress,
  isLookupReadyPostalCode,
  lookupPropertyAddress,
  splitStreetAndUnit,
} from "./address-lookup";

describe("address-lookup helper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects valid US 5-digit and ZIP+4 codes and international postal codes", () => {
    expect(isLookupReadyPostalCode("86336", "US")).toBe(true);
    expect(isLookupReadyPostalCode("86336-1234", "US")).toBe(true);
    expect(isLookupReadyPostalCode("8633", "US")).toBe(false);
    expect(isLookupReadyPostalCode("K1A 0B1", "CA")).toBe(true);
    expect(isLookupReadyPostalCode("12", "CA")).toBe(false);
  });

  it("calls /api/properties/lookup-address and returns resolved city, state, and coordinates", async () => {
    let capturedUrl = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      capturedUrl = String(input);
      return new Response(
        JSON.stringify({
          resolved: {
            city: "Sedona",
            stateProvince: "AZ",
            postalCode: "86336",
            countryCode: "US",
            lat: 34.8697,
            lng: -111.761,
            formattedAddress: "Sedona, AZ 86336",
            precision: "exact",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const result = await lookupPropertyAddress({
      addressLine1: "123 Canyon View Rd",
      postalCode: "86336",
      countryCode: "US",
      token: "test-token",
    });

    expect(capturedUrl).toContain("/api/properties/lookup-address?");
    expect(capturedUrl).toContain("postalCode=86336");
    expect(capturedUrl).toContain("addressLine1=123+Canyon+View+Rd");
    expect(result?.city).toBe("Sedona");
    expect(result?.stateProvince).toBe("AZ");
    expect(result?.lat).toBe(34.8697);
  });

  it("splits trailing unit/apt/building designators cleanly from street lines and full pasted addresses", () => {
    expect(splitStreetAndUnit("257 Clubhouse Dr #13")).toEqual({
      street: "257 Clubhouse Dr",
      unit: "#13",
    });
    expect(splitStreetAndUnit("257 Clubhouse Dr #13, Branson, MO 65616")).toEqual({
      street: "257 Clubhouse Dr",
      unit: "#13",
    });
    expect(splitStreetAndUnit("257 Clubhouse Dr, #13, Branson, MO 65616")).toEqual({
      street: "257 Clubhouse Dr",
      unit: "#13",
    });
    expect(splitStreetAndUnit("257 Clubhouse Dr #13 Branson MO 65616")).toEqual({
      street: "257 Clubhouse Dr",
      unit: "#13",
    });
    expect(splitStreetAndUnit("100 Ocean Blvd, Apt. 4B")).toEqual({
      street: "100 Ocean Blvd",
      unit: "Apt. 4B",
    });
    expect(splitStreetAndUnit("500 Resort Way, Bldg 2, Suite 200, Sedona, AZ 86336")).toEqual({
      street: "500 Resort Way",
      unit: "Bldg 2, Suite 200",
    });
    expect(splitStreetAndUnit("500 Resort Way Bldg 2 Unit 13")).toEqual({
      street: "500 Resort Way",
      unit: "Bldg 2 Unit 13",
    });
    expect(splitStreetAndUnit("123 Canyon View Rd")).toEqual({
      street: "123 Canyon View Rd",
      unit: null,
    });
    expect(splitStreetAndUnit("123 Canyon View Rd, Sedona, AZ 86336")).toEqual({
      street: "123 Canyon View Rd",
      unit: null,
    });

    expect(formatFullStreetAddress("257 Clubhouse Dr", "#13")).toBe("257 Clubhouse Dr #13");
    expect(formatFullStreetAddress("100 Ocean Blvd", "Apt 4B")).toBe("100 Ocean Blvd, Apt 4B");
    expect(formatFullStreetAddress("123 Canyon View Rd", "")).toBe("123 Canyon View Rd");
  });
});
