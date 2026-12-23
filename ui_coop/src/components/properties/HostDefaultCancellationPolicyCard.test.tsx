import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import HostDefaultCancellationPolicyCard from "./HostDefaultCancellationPolicyCard";

vi.mock("~/lib/cancellation-policies", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/cancellation-policies")>();
  return {
    ...actual,
    loadCancellationPolicySettings: async () => ({
      FLEXIBLE: {
        fullRefundHoursBeforeCheckIn: 24,
        partialRefundMinimumHoursBeforeCheckIn: 0,
        partialAccommodationRefundPercent: 0,
        partialCleaningRefundPercent: 0,
        serviceFeeRefundOnFull: true,
        bookingGracePeriodHours: 0,
        bookingGraceMinimumHoursBeforeCheckIn: 0,
      },
      MODERATE: {
        fullRefundHoursBeforeCheckIn: 120,
        partialRefundMinimumHoursBeforeCheckIn: 24,
        partialAccommodationRefundPercent: 50,
        partialCleaningRefundPercent: 100,
        serviceFeeRefundOnFull: true,
        bookingGracePeriodHours: 0,
        bookingGraceMinimumHoursBeforeCheckIn: 0,
      },
      STRICT: {
        fullRefundHoursBeforeCheckIn: 336,
        partialRefundMinimumHoursBeforeCheckIn: 168,
        partialAccommodationRefundPercent: 50,
        partialCleaningRefundPercent: 100,
        serviceFeeRefundOnFull: true,
        bookingGracePeriodHours: 48,
        bookingGraceMinimumHoursBeforeCheckIn: 336,
      },
    }),
  };
});

describe("HostDefaultCancellationPolicyCard", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("loads the host default cancellation policy and saves updates via PUT", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/users/me/default-cancellation-policy") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            hasCustomDefault: true,
            defaultCancellationPolicy: "FLEXIBLE",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/users/me/default-cancellation-policy") && init?.method === "PUT") {
        return new Response(
          JSON.stringify({
            hasCustomDefault: true,
            defaultCancellationPolicy: "STRICT",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    });

    render(() => (
      <HostDefaultCancellationPolicyCard getIdToken={async () => "fake-token"} />
    ));

    await waitFor(() => {
      expect(screen.getByText("Flexible")).toBeTruthy();
      expect(screen.getByText("Saved Default")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Change Default Policy/i }));
    flush();

    const strictCardBtn = await screen.findByRole("button", { name: /Strict/i });
    fireEvent.click(strictCardBtn);
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Save Default Policy/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Default cancellation policy set to Strict!/i)
      ).toBeTruthy();
    });

    const putCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        String(url).includes("/api/users/me/default-cancellation-policy") &&
        init?.method === "PUT"
    );
    expect(putCall).toBeTruthy();
    expect(JSON.parse(String(putCall?.[1]?.body))).toEqual({
      cancellationPolicy: "STRICT",
    });
  });
});
