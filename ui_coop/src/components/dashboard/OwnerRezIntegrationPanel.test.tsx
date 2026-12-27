import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import OwnerRezIntegrationPanel from "./OwnerRezIntegrationPanel";

vi.mock("~/lib/auth-context", () => ({
  useAuth: () => ({
    getIdToken: async () => "test-token",
    refreshProfile: async () => {},
  }),
}));

describe("OwnerRezIntegrationPanel", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("loads PMS status, switches a property to OwnerRez mode, and saves its iCal sync settings", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/integrations/ownerrez/status")) {
        return new Response(
          JSON.stringify({
            oauthConfigured: false,
            oauthRedirectUri: "https://api.example.com/api/integrations/ownerrez/oauth/callback",
            webhookUrl: "https://api.example.com/api/integrations/ownerrez/webhook",
            connected: false,
            connectedAt: null,
            ownerrezUserId: null,
            defaultManagementMode: "VMP",
            properties: [
              {
                id: "prop-1",
                title: "Lakeview Cabin",
                city: "Branson",
                stateProvince: "MO",
                status: "ACTIVE",
                managementMode: "VMP",
                ownerrezPropertyId: null,
                ownerrezIcalUrl: null,
                ownerrezSyncedAt: null,
                ownerrezSyncError: null,
                icalExportUrl: "https://api.example.com/api/properties/prop-1/calendar.ics?token=abc",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/integrations/ownerrez/properties/prop-1") && init?.method === "PATCH") {
        return new Response(
          JSON.stringify({
            property: {
              id: "prop-1",
              managementMode: "OWNERREZ",
              ownerrezIcalUrl: "https://app.ownerrez.com/feeds/ical/demo",
            },
            sync: { blocksImported: 2, warnings: [] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(() => <OwnerRezIntegrationPanel />);

    await waitFor(() => {
      expect(screen.getByText("Lakeview Cabin")).toBeTruthy();
    });

    expect(screen.getByText(/2-Way iCal Ready/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^OwnerRez Managed$/i }));
    flush();

    const icalInput = screen.getByPlaceholderText(/https:\/\/app\.ownerrez\.com\/feeds\/ical/i);
    fireEvent.input(icalInput, {
      target: { value: "https://app.ownerrez.com/feeds/ical/demo" },
    });
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Save & Sync/i }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).includes("/api/integrations/ownerrez/properties/prop-1") &&
            init?.method === "PATCH"
        )
      ).toBe(true);
    });
  });
});
