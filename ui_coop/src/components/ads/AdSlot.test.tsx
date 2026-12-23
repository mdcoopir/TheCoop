import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, render, screen } from "@solidjs/testing-library";
import {
  buildInterleavedAdSlides,
  resolveLinkTarget,
  sortAdCampaignsByPriority,
} from "./AdSlot";
import GoogleAdSenseUnit from "./GoogleAdSenseUnit";
import { getAdSenseConfig } from "~/lib/adsense-config";

describe("AdSlot alternating carousel & GoogleAdSenseUnit", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    delete window.__APP_CONFIG__;
    delete window.adsbygoogle;
    document
      .querySelectorAll('script[src*="googlesyndication.com"]')
      .forEach((node) => node.remove());
  });

  it("sorts USER_PAID Ad Manager campaigns ahead of INTERNAL_PROMO campaigns", () => {
    const sorted = sortAdCampaignsByPriority([
      {
        id: "promo-1",
        placement: "SEARCH_TOP",
        sourceType: "INTERNAL_PROMO",
        title: "Internal Promo",
        imageUrl: "https://example.com/1.jpg",
        targetUrl: "/search",
      },
      {
        id: "paid-1",
        placement: "SEARCH_TOP",
        sourceType: "USER_PAID",
        title: "Paid Host Campaign",
        imageUrl: "https://example.com/2.jpg",
        targetUrl: "https://example.com/villa",
      },
    ]);

    expect(sorted[0]?.id).toBe("paid-1");
    expect(sorted[1]?.id).toBe("promo-1");
  });

  it("alternates customer ads and Google AdSense every other slide with paid customer ads first", () => {
    // Empty customer inventory -> Google AdSense only
    expect(buildInterleavedAdSlides([])).toEqual([{ kind: "GOOGLE", key: "google-0" }]);

    // Multiple customer ads -> [USER_PAID, GOOGLE, INTERNAL_PROMO, GOOGLE]
    const slides = buildInterleavedAdSlides([
      {
        id: "promo-1",
        placement: "HOME_HERO",
        sourceType: "INTERNAL_PROMO",
        title: "Promo",
        imageUrl: "https://example.com/promo.jpg",
        targetUrl: "/search",
      },
      {
        id: "paid-1",
        placement: "HOME_HERO",
        sourceType: "USER_PAID",
        title: "Customer Paid Ad",
        imageUrl: "https://example.com/paid.jpg",
        targetUrl: "https://example.com/stay",
      },
    ]);

    expect(slides.map((s) => (s.kind === "CAMPAIGN" ? s.campaign.id : "GOOGLE"))).toEqual([
      "paid-1",
      "GOOGLE",
      "promo-1",
      "GOOGLE",
    ]);
  });

  it("attaches the campaign title as an ad filter label on internal /search links only", () => {
    expect(resolveLinkTarget("/search?city=Flagstaff", "Cozy Flagstaff Pines")).toEqual({
      href: "/search?city=Flagstaff&ad=Cozy+Flagstaff+Pines",
      isExternal: false,
    });
    expect(resolveLinkTarget("/properties/abc-123", "Oceanfront Villa")).toEqual({
      href: "/properties/abc-123",
      isExternal: false,
    });
    expect(resolveLinkTarget("https://advertiser.example.com/deals", "External Deal")).toEqual({
      href: "https://advertiser.example.com/deals",
      isExternal: true,
    });
  });

  it("renders a labeled Google AdSense 3rd-party placeholder slot when Publisher ID is not configured", () => {
    vi.stubEnv("VITE_ADSENSE_CLIENT_ID", "");
    render(() => <GoogleAdSenseUnit placement="HOME_HERO" />);
    flush();

    expect(screen.getByText(/Sponsored · Google AdSense/i)).toBeInTheDocument();
    expect(screen.getByText(/Google AdSense · Home Page Banner/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Launch Priority Ad/i })).toHaveAttribute(
      "href",
      "/dashboard/ads"
    );
  });

  it("renders live <ins class='adsbygoogle'> unit and loads AdSense script when VITE_ADSENSE_CLIENT_ID is configured", () => {
    window.__APP_CONFIG__ = {
      VITE_ADSENSE_CLIENT_ID: "ca-pub-1234567890123456",
      VITE_ADSENSE_SLOT_SEARCH_TOP: "9876543210",
      VITE_ADSENSE_TEST_MODE: "true",
    };

    expect(getAdSenseConfig("SEARCH_TOP")).toEqual({
      clientId: "ca-pub-1234567890123456",
      slotId: "9876543210",
      testMode: true,
    });

    const { container } = render(() => <GoogleAdSenseUnit placement="SEARCH_TOP" />);
    flush();

    const ins = container.querySelector("ins.adsbygoogle");
    expect(ins).not.toBeNull();
    expect(ins).toHaveAttribute("data-ad-client", "ca-pub-1234567890123456");
    expect(ins).toHaveAttribute("data-ad-slot", "9876543210");
    expect(ins).toHaveAttribute("data-adtest", "on");

    const script = document.querySelector<HTMLScriptElement>(
      'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'
    );
    expect(script).not.toBeNull();
    expect(script?.src).toContain("ca-pub-1234567890123456");
    expect(Array.isArray(window.adsbygoogle)).toBe(true);
    expect(window.adsbygoogle?.length).toBeGreaterThanOrEqual(1);
  });
});
