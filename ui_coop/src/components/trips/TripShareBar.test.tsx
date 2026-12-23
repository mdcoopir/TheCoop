import { describe, expect, it } from "vitest";
import { render, screen } from "@solidjs/testing-library";
import TripShareBar, { buildTripShareLinks } from "./TripShareBar";

describe("TripShareBar", () => {
  it("builds valid share links for email, text/SMS, Facebook, X, and TikTok", () => {
    const shareUrl = "https://example.com/trips/shared/a1b2c3d4e5f60718293a4b5c";
    const links = buildTripShareLinks({
      shareUrl,
      title: "Sedona Desert Adventure",
      destination: "Sedona, AZ",
    });

    expect(links.emailHref.startsWith("mailto:?subject=")).toBe(true);
    expect(links.emailHref).toContain(encodeURIComponent(shareUrl));

    expect(links.smsHref.startsWith("sms:?&body=")).toBe(true);
    expect(links.smsHref).toContain(encodeURIComponent("Sedona Desert Adventure"));

    expect(links.facebookHref).toBe(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`
    );

    expect(links.xHref).toContain("https://twitter.com/intent/tweet?");
    expect(links.xHref).toContain(encodeURIComponent(shareUrl));

    expect(links.tiktokCaption).toContain("#travel");
    expect(links.tiktokCaption).toContain(shareUrl);
  });

  it("renders Copy Link, Email, Text, Facebook, TikTok, and X sharing controls", () => {
    const shareUrl = "https://example.com/trips/shared/a1b2c3d4e5f60718293a4b5c";
    render(() => (
      <TripShareBar
        shareUrl={shareUrl}
        title="Coastal Family Week"
        destination="Malibu, CA"
      />
    ));

    expect(screen.getByLabelText("Shareable trip journal link")).toHaveValue(shareUrl);
    expect(screen.getByRole("button", { name: /Copy Link/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Email/i })).toHaveAttribute(
      "href",
      expect.stringMatching(/^mailto:/)
    );
    expect(screen.getByRole("link", { name: /Text \/ SMS/i })).toHaveAttribute(
      "href",
      expect.stringMatching(/^sms:/)
    );
    expect(screen.getByRole("link", { name: /Facebook/i })).toHaveAttribute(
      "href",
      expect.stringContaining("facebook.com/sharer/sharer.php")
    );
    expect(screen.getByRole("button", { name: /TikTok/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /X \(Twitter\)/i })).toHaveAttribute(
      "href",
      expect.stringContaining("twitter.com/intent/tweet")
    );
  });
});
