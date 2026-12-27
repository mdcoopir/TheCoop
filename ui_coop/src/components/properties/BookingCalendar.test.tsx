import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import BookingCalendar from "./BookingCalendar";

vi.mock("~/lib/auth-context", () => ({
  useAuth: () => ({
    user: () => null,
    getIdToken: async () => "fake-token",
  }),
}));

vi.mock("~/lib/platform-pricing", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/platform-pricing")>();
  return {
    ...actual,
    loadPlatformPricing: async () => ({
      bookingServiceFeeBasisPoints: 1000,
      standardBookingServiceFeeBasisPoints: 1000,
      premiumMonthlyPriceCents: 999,
      premiumAnnualPriceCents: 9900,
      guestPlusBookingFeeDiscountPercent: 20,
      featuredPropertyMonthlyPriceCents: 1900,
    }),
  };
});

describe("BookingCalendar", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("displays 2 consecutive months starting with the current month", () => {
    const today = new Date();
    const y1 = today.getFullYear();
    const m1 = today.getMonth();
    const y2 = m1 === 11 ? y1 + 1 : y1;
    const m2 = (m1 + 1) % 12;

    const firstLabel = new Date(y1, m1, 1).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
    const secondLabel = new Date(y2, m2, 1).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });

    render(() => (
      <BookingCalendar
        propertyId="prop-1"
        baseNightlyRateCents={15000}
        cleaningFeeCents={7500}
        securityDepositCents={0}
        maxGuests={6}
        blockedRanges={[]}
        rateOverrides={[]}
      />
    ));

    expect(screen.getByRole("heading", { name: firstLabel })).toBeTruthy();
    expect(screen.getByRole("heading", { name: secondLabel })).toBeTruthy();
  });

  it("runs a dry-run booking simulation in previewMode without calling /api/bookings", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(() => (
      <BookingCalendar
        propertyId="prop-draft-1"
        baseNightlyRateCents={15000}
        cleaningFeeCents={7500}
        securityDepositCents={0}
        maxGuests={6}
        blockedRanges={[]}
        rateOverrides={[]}
        previewMode
      />
    ));

    expect(screen.getByText("Dry-Run Booking Simulator")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reserve & Checkout/i })).toBeNull();

    const dryRunBtn = screen.getByRole("button", {
      name: /Test Booking Flow \(Dry Run\)/i,
    }) as HTMLButtonElement;
    expect(dryRunBtn.disabled).toBe(true);

    // Pick days 10 and 13 from the second displayed month (always in the future & open)
    const day10Buttons = screen.getAllByRole("button", { name: "10" });
    const day13Buttons = screen.getAllByRole("button", { name: "13" });
    fireEvent.click(day10Buttons[1]!);

    await waitFor(() => {
      expect(screen.getByText("Select check-out")).toBeTruthy();
    });

    fireEvent.click(day13Buttons[1]!);

    await waitFor(() => {
      expect(screen.getByText("3 nights")).toBeTruthy();
      expect(dryRunBtn.disabled).toBe(false);
    });

    fireEvent.click(dryRunBtn);

    await waitFor(() => {
      expect(screen.getByText(/Simulated Checkout/i)).toBeTruthy();
      expect(screen.getByText(/Estimated Host Payout \(100%\)/i)).toBeTruthy();
      // 3 nights ($450) + cleaning ($75) = $525 host payout; + 10% service fee ($45) = $570 guest total
      expect(screen.getByText("$525.00")).toBeTruthy();
      expect(screen.getAllByText("$570.00").length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getByRole("button", { name: /Simulate Successful Payment/i }));

    await waitFor(() => {
      expect(screen.getByText("Simulated Booking Confirmed")).toBeTruthy();
      expect(screen.getByText(/no card was charged/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Reset Test/i }));

    await waitFor(() => {
      const resetDryRunBtn = screen.getByRole("button", {
        name: /Test Booking Flow \(Dry Run\)/i,
      }) as HTMLButtonElement;
      expect(resetDryRunBtn.disabled).toBe(true);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("disables restricted dates for check-in/check-out while allowing guests to stay through them", async () => {
    const today = new Date();
    const y2 = today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear();
    const m2 = ((today.getMonth() + 1) % 12) + 1;
    const restrictedIso = `${y2}-${String(m2).padStart(2, "0")}-12`;

    render(() => (
      <BookingCalendar
        propertyId="prop-holiday"
        baseNightlyRateCents={15000}
        cleaningFeeCents={7500}
        securityDepositCents={0}
        maxGuests={6}
        blockedRanges={[]}
        rateOverrides={[]}
        dateRestrictions={[
          {
            id: "rest-1",
            restrictedDate: restrictedIso,
            noCheckIn: true,
            noCheckOut: true,
            repeatAnnually: false,
            label: "Holiday",
          },
        ]}
      />
    ));

    // Day 12 in the second displayed month is disabled as a check-in date
    const day12Buttons = screen.getAllByRole("button", { name: "12" });
    expect((day12Buttons[1] as HTMLButtonElement).disabled).toBe(true);

    // Pick Day 10 as Check-In -> Day 12 is STILL disabled as Check-Out, but Day 14 (staying through Day 12) is enabled!
    const day10Buttons = screen.getAllByRole("button", { name: "10" });
    const day14Buttons = screen.getAllByRole("button", { name: "14" });
    fireEvent.click(day10Buttons[1]!);

    await waitFor(() => {
      expect(screen.getByText("Select check-out")).toBeTruthy();
      expect((screen.getAllByRole("button", { name: "12" })[1] as HTMLButtonElement).disabled).toBe(
        true
      );
      expect((day14Buttons[1] as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(day14Buttons[1]!);

    await waitFor(() => {
      expect(screen.getByText("4 nights")).toBeTruthy();
    });
  });

  it("lets guests type check-in and check-out dates directly and validates unavailable or restricted dates", async () => {
    const today = new Date();
    const y2 = today.getMonth() === 11 ? today.getFullYear() + 1 : today.getFullYear();
    const m2 = ((today.getMonth() + 1) % 12) + 1;
    const mm = String(m2).padStart(2, "0");

    render(() => (
      <BookingCalendar
        propertyId="prop-typed"
        baseNightlyRateCents={15000}
        cleaningFeeCents={7500}
        securityDepositCents={0}
        maxGuests={6}
        blockedRanges={[
          {
            id: "blk-1",
            blockedDates: `[${y2}-${mm}-18,${y2}-${mm}-20)`,
            reason: "BOOKED",
          },
        ]}
        rateOverrides={[]}
      />
    ));

    const checkInInput = screen.getByRole("textbox", { name: /check-in date/i }) as HTMLInputElement;
    const checkOutInput = screen.getByRole("textbox", { name: /check-out date/i }) as HTMLInputElement;

    // Typing an unavailable date shows an error
    fireEvent.input(checkInInput, { target: { value: `${mm}-18-${y2}` } });
    await waitFor(() => {
      expect(screen.getByText(/unavailable/i)).toBeTruthy();
    });

    // Typing valid open dates updates nights and normalizes to MM-DD-YYYY on blur
    fireEvent.input(checkInInput, { target: { value: `${m2}/10/${y2}` } });
    fireEvent.blur(checkInInput);
    fireEvent.input(checkOutInput, { target: { value: `${m2}/14/${y2}` } });
    fireEvent.blur(checkOutInput);

    await waitFor(() => {
      expect(checkInInput.value).toBe(`${mm}-10-${y2}`);
      expect(checkOutInput.value).toBe(`${mm}-14-${y2}`);
      expect(screen.getByText("4 nights")).toBeTruthy();
    });
  });
});
