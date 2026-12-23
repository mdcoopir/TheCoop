import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import SystemMessageBanner, {
  SYSTEM_BANNER_DISMISS_STORAGE_KEY,
} from "./SystemMessageBanner";

describe("SystemMessageBanner", () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("displays the admin system message and hides it for the session when closed", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          banner: {
            message: "Holiday savings: 7% platform fee all season!",
            tone: "SUCCESS",
            updatedAt: "2026-12-17T12:00:00.000Z",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => <SystemMessageBanner />);

    await waitFor(() => {
      expect(
        screen.getByText("Holiday savings: 7% platform fee all season!")
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Close system message/i }));
    flush();

    expect(
      screen.queryByText("Holiday savings: 7% platform fee all season!")
    ).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem(SYSTEM_BANNER_DISMISS_STORAGE_KEY)).toContain(
      "Holiday savings: 7% platform fee all season!"
    );

    // Remounting within the same session keeps it closed
    cleanup();
    render(() => <SystemMessageBanner />);
    await new Promise((r) => setTimeout(r, 20));
    expect(
      screen.queryByText("Holiday savings: 7% platform fee all season!")
    ).not.toBeInTheDocument();
  });

  it("does not render anything when the admin message is blank", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          banner: {
            message: "",
            tone: "INFO",
            updatedAt: null,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => <SystemMessageBanner />);
    await new Promise((r) => setTimeout(r, 20));

    expect(screen.queryByRole("region", { name: "System announcement" })).not.toBeInTheDocument();
  });

  it("hides scheduled future banners and expired banners outside their timebox", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          banner: {
            message: "Future Grand Opening!",
            tone: "SUCCESS",
            startsAt: "2099-01-01T00:00:00.000Z",
            endsAt: null,
            updatedAt: "2026-12-17T12:00:00.000Z",
            active: false,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => <SystemMessageBanner />);
    await new Promise((r) => setTimeout(r, 20));

    expect(screen.queryByText("Future Grand Opening!")).not.toBeInTheDocument();
  });

  it("displays multiple overlapping active banners and closes them independently per session", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          banners: [
            {
              id: "b-1",
              message: "Urgent maintenance at midnight",
              tone: "ALERT",
              updatedAt: "2026-12-17T12:00:00.000Z",
              active: true,
            },
            {
              id: "b-2",
              message: "Grand Opening 7% fee!",
              tone: "SUCCESS",
              updatedAt: "2026-12-17T12:00:00.000Z",
              active: true,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    render(() => <SystemMessageBanner />);

    await waitFor(() => {
      expect(screen.getByText("Urgent maintenance at midnight")).toBeInTheDocument();
      expect(screen.getByText("Grand Opening 7% fee!")).toBeInTheDocument();
    });

    // Close only the first banner; second banner remains visible
    fireEvent.click(
      screen.getByRole("button", { name: /Close system message: Urgent maintenance at midnight/i })
    );
    flush();

    expect(screen.queryByText("Urgent maintenance at midnight")).not.toBeInTheDocument();
    expect(screen.getByText("Grand Opening 7% fee!")).toBeInTheDocument();
  });

  it("renders the animated celebratory grand opening style when tone is CELEBRATION", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          banners: [
            {
              id: "b-grand-opening",
              message: "Grand Opening! Book direct with our 7% platform fee.",
              tone: "CELEBRATION",
              updatedAt: "2026-12-17T12:00:00.000Z",
              active: true,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const { container } = render(() => <SystemMessageBanner />);

    await waitFor(() => {
      expect(
        screen.getByText("Grand Opening! Book direct with our 7% platform fee.")
      ).toBeInTheDocument();
    });

    const bannerEl = container.querySelector(".system-banner-celebration");
    expect(bannerEl).not.toBeNull();
    expect(container.querySelectorAll(".celebration-confetti-piece").length).toBeGreaterThan(0);
  });
});
