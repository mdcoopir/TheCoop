import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import HostPricingStrategyPanel from "./HostPricingStrategyPanel";

describe("HostPricingStrategyPanel", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("reveals tailored date/time setup options after selecting a pricing strategy and gates AI to Host Plus", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          property: {
            baseNightlyRateCents: 20000,
            pricingStrategy: "FIXED_BASE",
            weekendNightlyRateCents: null,
            weekendDays: [5, 6],
            weeklyDiscountPercent: 0,
            monthlyDiscountPercent: 0,
            minNights: 1,
            maxNights: 30,
          },
          rateOverrides: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => (
      <HostPricingStrategyPanel
        propertyId="prop-1"
        propertyTitle="Sedona Canyon Villa"
        isHostPlus={false}
        getIdToken={async () => "fake-token"}
        onClose={vi.fn()}
      />
    ));

    await waitFor(() => {
      expect(screen.getByText(/Step 1 — Select Your Pricing Strategy/i)).toBeInTheDocument();
    });

    // Initially FIXED_BASE: weekend & seasonal controls are hidden
    expect(screen.queryByText(/Weekend Nightly Rate/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Seasonal & Holiday Date Windows/i)).not.toBeInTheDocument();

    // Selecting Weekend & Weekday Pricing reveals weekend rate & day setup
    fireEvent.click(screen.getByRole("button", { name: /Weekend & Weekday Pricing/i }));
    flush();
    expect(screen.getByText(/Weekend Nightly Rate/i)).toBeInTheDocument();
    expect(screen.getByText(/Days Treated as Weekend Nights/i)).toBeInTheDocument();

    // Selecting Seasonal & Holiday Rates reveals seasonal date windows
    fireEvent.click(screen.getByRole("button", { name: /Seasonal & Holiday Rates/i }));
    flush();
    expect(screen.getByText(/Seasonal & Holiday Date Windows/i)).toBeInTheDocument();

    // Selecting Weekly & Monthly Discounts reveals stay-length discount controls
    fireEvent.click(screen.getByRole("button", { name: /Weekly & Monthly Discounts/i }));
    flush();
    expect(screen.getByText(/Weekly Stay Discount/i)).toBeInTheDocument();
    expect(screen.getByText(/Monthly Stay Discount/i)).toBeInTheDocument();

    // Non-Host Plus clicking AI Recommend Strategy sees 2-link Host Plus upgrade promo
    fireEvent.click(screen.getByRole("button", { name: /AI Recommend Strategy/i }));
    flush();
    expect(screen.getByRole("link", { name: /^Subscribe$/i })).toHaveAttribute(
      "href",
      "/account/subscription?plan=host_plus&action=subscribe&returnTo=%2Fdashboard#host-plus-details"
    );
    expect(screen.getByRole("link", { name: /More Information/i })).toHaveAttribute(
      "href",
      "/account/subscription?plan=host_plus&view=info&returnTo=%2Fdashboard#host-plus-details"
    );

    // Non-Host Plus clicking Get AI Price on Base Nightly Rate also shows upgrade callout
    fireEvent.click(screen.getByRole("button", { name: /Get AI Price/i }));
    flush();
    expect(
      screen.getByText(/Upgrade to Host Plus to get AI-powered Base Nightly Rates/i)
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/To use this feature, you have to be a Host Plus member/i).length
    ).toBeGreaterThanOrEqual(1);
  });

  it("shows track-changes diff (crossed-out old price + proposed new price) with Accept and Decline when clicking Get AI Price", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/ai-pricing-agent/estimate")) {
        return new Response(
          JSON.stringify({
            estimate: {
              aiSuggestedNightlyRateCents: 21_500,
              rawAiRateCents: 21_500,
              positioningTiers: {
                conservativeRateCents: 18_500,
                marketRateCents: 21_500,
                premiumRateCents: 25_000,
              },
              recommendedMinRateCents: 15_500,
              recommendedWeekendNightlyRateCents: 25_500,
              recommendedMinNights: 2,
              recommendedMaxNights: 30,
              recommendedWeeklyDiscountPercent: 10,
              recommendedMonthlyDiscountPercent: 20,
              marketAdrCents: 22_000,
              estimatedOccupancyPercent: 58,
              webGrounded: true,
              confidence: "HIGH",
              marketComps: {
                compCount: 4,
                medianRateCents: 21_500,
                p25RateCents: 18_500,
                p75RateCents: 25_000,
                scopeLabel: "Sedona, AZ comparable listings",
              },
              rationale: "Local 2BR comps support $215/night median.",
              seasonalSuggestions: [],
              extractionMode: "AI",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          property: {
            baseNightlyRateCents: 20_000,
            pricingStrategy: "FIXED_BASE",
            weekendNightlyRateCents: null,
            weekendDays: [5, 6],
            weeklyDiscountPercent: 0,
            monthlyDiscountPercent: 0,
            minNights: 1,
            maxNights: 30,
          },
          rateOverrides: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    render(() => (
      <HostPricingStrategyPanel
        propertyId="prop-2"
        propertyTitle="Sedona Canyon Villa"
        isHostPlus={true}
        getIdToken={async () => "fake-token"}
        onClose={vi.fn()}
      />
    ));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Get AI Price/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Get AI Price/i }));

    await waitFor(() => {
      expect(screen.getByText(/AI Recommended Base Price: \$215\/night/i)).toBeInTheDocument();
    });

    // Track-changes diff shows crossed-out $200, proposed $215, and Accept / Decline buttons
    const diffGroup = screen.getByRole("group", { name: /Suggested AI Base Nightly Rate change/i });
    expect(diffGroup).toBeInTheDocument();
    expect(diffGroup.querySelector("del")?.textContent).toBe("$200");
    expect(diffGroup.querySelector("ins")?.textContent).toBe("$215");

    // Switching to Premium tier updates the proposed diff to $250 without committing yet
    fireEvent.click(screen.getByRole("button", { name: /Premium · \$250\/nt/i }));
    flush();
    expect(diffGroup.querySelector("del")?.textContent).toBe("$200");
    expect(diffGroup.querySelector("ins")?.textContent).toBe("$250");

    // Clicking Decline preserves the original $200 untouched
    fireEvent.click(screen.getByRole("button", { name: /Decline AI price suggestion/i }));
    flush();
    const baseInputAfterDecline = screen.getByLabelText(
      /Base Nightly Rate \(USD\)/i
    ) as HTMLInputElement;
    expect(baseInputAfterDecline.value).toBe("200");

    // Re-running Get AI Price (which briefly shows "AI Price Ready!") and clicking Accept applies the proposed $215
    fireEvent.click(screen.getByRole("button", { name: /Get AI Price|AI Price Ready/i }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Accept AI price of \$215/i })
      ).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Accept AI price of \$215/i }));
    flush();
    const baseInputAfterAccept = screen.getByLabelText(
      /Base Nightly Rate \(USD\)/i
    ) as HTMLInputElement;
    expect(baseInputAfterAccept.value).toBe("215");
  });
});
