import { afterEach, describe, expect, it, vi } from "vitest";
import { isLookupReadyPostalCode, lookupPropertyAddress } from "./address-lookup";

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
});
