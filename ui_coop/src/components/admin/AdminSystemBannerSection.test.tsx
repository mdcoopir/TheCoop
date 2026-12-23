import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import AdminSystemBannerSection from "./AdminSystemBannerSection";

describe("AdminSystemBannerSection (overlapping messages & >3 warning)", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("warns when more than 3 overlapping messages are scheduled while still allowing create, edit, and delete", async () => {
    const initialMessages = [
      {
        id: "msg-1",
        message: "Grand Opening Special!",
        tone: "SUCCESS",
        startsAt: null,
        endsAt: null,
        updatedAt: "2026-12-01T00:00:00.000Z",
        status: "ACTIVE",
        active: true,
      },
      {
        id: "msg-2",
        message: "Holiday Notice",
        tone: "INFO",
        startsAt: null,
        endsAt: null,
        updatedAt: "2026-12-01T00:00:00.000Z",
        status: "ACTIVE",
        active: true,
      },
      {
        id: "msg-3",
        message: "Weather Alert",
        tone: "WARNING",
        startsAt: null,
        endsAt: null,
        updatedAt: "2026-12-01T00:00:00.000Z",
        status: "ACTIVE",
        active: true,
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.endsWith("/api/admin/system-messages") && method === "GET") {
        return new Response(
          JSON.stringify({
            messages: initialMessages,
            activeBanners: initialMessages,
            overlapWarning: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/api/admin/system-messages") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const created = {
          id: "msg-4",
          ...body,
          updatedAt: "2026-12-17T12:00:00.000Z",
          status: "ACTIVE",
          active: true,
        };
        return new Response(
          JSON.stringify({
            message: created,
            activeBanners: [...initialMessages, created],
            peakConcurrent: 4,
            overlapWarning:
              "Warning: Up to 4 system messages overlap during this timebox (recommended maximum is 3 at once).",
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/api/admin/system-messages/msg-1") && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const updated = {
          ...initialMessages[0],
          ...body,
          updatedAt: "2026-12-17T12:05:00.000Z",
        };
        return new Response(
          JSON.stringify({
            message: updated,
            activeBanners: [updated],
            overlapWarning: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/api/admin/system-messages/msg-1") && method === "DELETE") {
        return new Response(
          JSON.stringify({
            deletedId: "msg-1",
            activeBanners: initialMessages.slice(1),
            overlapWarning: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ error: "Not mocked" }), { status: 404 });
    });

    render(() => <AdminSystemBannerSection getIdToken={async () => "admin-token"} />);

    await waitFor(() => {
      expect(screen.getByText("Grand Opening Special!")).toBeInTheDocument();
    });

    // 1. Typing a 4th overlapping message shows live pre-save warning (>3) AND allows saving
    const msgInput = screen.getByPlaceholderText(/Grand Opening!/i) as HTMLInputElement;
    msgInput.value = "Fourth Overlapping Announcement";
    fireEvent.input(msgInput);
    flush();

    expect(screen.getByRole("alert")).toHaveTextContent(/4 overlapping system messages/i);

    fireEvent.click(screen.getByRole("button", { name: /Schedule System Message/i }));
    flush();

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: /Delete system message: Fourth Overlapping Announcement/i,
        })
      ).toBeInTheDocument();
    });

    // 2. Edit first message and then delete it
    fireEvent.click(screen.getAllByRole("button", { name: /^Edit$/i })[0]!);
    flush();
    msgInput.value = "Updated Grand Opening!";
    fireEvent.input(msgInput);
    flush();
    fireEvent.click(screen.getByRole("button", { name: /Update System Message/i }));
    flush();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Delete system message: Updated Grand Opening!/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Delete system message: Updated Grand Opening!/i })
    );
    flush();

    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: /Delete system message: Updated Grand Opening!/i })
      ).not.toBeInTheDocument();
    });
  });
});
