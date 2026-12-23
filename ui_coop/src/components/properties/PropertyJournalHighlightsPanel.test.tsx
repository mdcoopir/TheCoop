import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@solidjs/testing-library";
import PropertyJournalHighlightsPanel from "./PropertyJournalHighlightsPanel";

describe("PropertyJournalHighlightsPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("tells non-Host Plus members that Host Plus membership is required and links to upgrade", () => {
    render(() => (
      <PropertyJournalHighlightsPanel
        propertyId="prop-1"
        propertyTitle="Cabin Under the Pines"
        isHostPlus={false}
        getIdToken={async () => "fake-token"}
        onClose={() => {}}
      />
    ));

    expect(screen.getByText(/Host Plus Membership Required/i)).toBeInTheDocument();
    expect(
      screen.getByText(/You need to be a/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Upgrade to Host Plus/i })
    ).toHaveAttribute(
      "href",
      "/account/subscription?plan=host_plus&action=subscribe#host-plus-details"
    );
    expect(
      screen.getByRole("link", { name: /More Information/i })
    ).toHaveAttribute(
      "href",
      "/account/subscription?plan=host_plus&view=info#host-plus-details"
    );
    expect(
      screen.queryByRole("button", { name: /Pull AI Highlights/i })
    ).not.toBeInTheDocument();
  });

  it("loads highlights and lets Host Plus members pull and select highlights for their property page", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          isHostPlus: true,
          maxSelected: 8,
          sharedJournalCount: 2,
          highlights: [
            {
              id: "hl-1",
              journalId: "j-1",
              headline: "Red Rock Sunrise Patio",
              highlightText: "Morning coffee overlooking the red rocks was magical.",
              guestFirstName: "Alex",
              stayMonthLabel: "July 2026",
              isSelected: true,
              displayOrder: 0,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => (
      <PropertyJournalHighlightsPanel
        propertyId="prop-1"
        propertyTitle="Red Rock Desert Retreat"
        isHostPlus={true}
        getIdToken={async () => "fake-token"}
        onClose={() => {}}
      />
    ));

    await waitFor(() => {
      expect(screen.getByText("Red Rock Sunrise Patio")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: /Pull AI Highlights/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Save to Property Page/i })
    ).toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toBeChecked();
  });
});
