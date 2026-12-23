import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@solidjs/testing-library";
import PlusSavingsPromo from "./PlusSavingsPromo";

describe("PlusSavingsPromo", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders Guest Plus savings message with both Subscribe and More Information links", () => {
    render(() => (
      <PlusSavingsPromo
        plan="GUEST_PLUS"
        returnTo="/properties/prop-123"
        headline="Save $14.00 on this stay with Guest Plus"
        detail="Guest Plus members get 20% off booking service fees."
      />
    ));

    expect(screen.getByText(/Save \$14\.00 on this stay with Guest Plus/i)).toBeInTheDocument();

    const subscribeLink = screen.getByRole("link", { name: /^Subscribe$/i });
    const moreInfoLink = screen.getByRole("link", { name: /More Information/i });

    expect(subscribeLink).toHaveAttribute(
      "href",
      "/account/subscription?plan=guest_plus&action=subscribe&returnTo=%2Fproperties%2Fprop-123#guest-plus-details"
    );
    expect(moreInfoLink).toHaveAttribute(
      "href",
      "/account/subscription?plan=guest_plus&view=info&returnTo=%2Fproperties%2Fprop-123#guest-plus-details"
    );
  });

  it("renders Host Plus savings message with both Subscribe and More Information links", () => {
    render(() => (
      <PlusSavingsPromo
        plan="HOST_PLUS"
        returnTo="/dashboard"
        headline="Save $1.90/mo (10% off) on Host Listing Boosts with Host Plus"
        detail="Host Plus saves on Featured Property placements and ads."
      />
    ));

    expect(screen.getByText(/Host Listing Boosts with Host Plus/i)).toBeInTheDocument();

    const subscribeLink = screen.getByRole("link", { name: /^Subscribe$/i });
    const moreInfoLink = screen.getByRole("link", { name: /More Information/i });

    expect(subscribeLink).toHaveAttribute(
      "href",
      "/account/subscription?plan=host_plus&action=subscribe&returnTo=%2Fdashboard#host-plus-details"
    );
    expect(moreInfoLink).toHaveAttribute(
      "href",
      "/account/subscription?plan=host_plus&view=info&returnTo=%2Fdashboard#host-plus-details"
    );
  });
});
