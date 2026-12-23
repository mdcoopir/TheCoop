import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@solidjs/testing-library";
import PayPalVenmoButtons, { buildPayPalSdkScriptUrl } from "./PayPalVenmoButtons";

vi.mock("~/lib/auth-context", () => ({
  useAuth: () => ({
    getIdToken: async () => "fake-token",
  }),
}));

describe("PayPalVenmoButtons", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("builds PayPal JS SDK URL with Venmo enabled in USD and duplicate card/credit funding disabled", () => {
    const url = buildPayPalSdkScriptUrl("test-client-id-123");
    expect(url).toContain("https://www.paypal.com/sdk/js?");
    expect(url).toContain("client-id=test-client-id-123");
    expect(url).toContain("currency=USD");
    expect(url).toContain("intent=capture");
    expect(url).toContain("enable-funding=venmo");
    expect(url).toContain("disable-funding=card%2Ccredit");
  });

  it("stays hidden cleanly when PayPal is not yet configured on the server", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ enabled: false, clientId: null, env: "sandbox" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
    );

    const { container } = render(() => (
      <PayPalVenmoButtons bookingId="bk-1" amountCents={15000} />
    ));

    await waitFor(() => {
      expect(container.textContent?.trim()).toBe("");
    });
  });
});
