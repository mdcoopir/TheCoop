import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import HostDashboardTabs, { type HostDashboardTabKey } from "./HostDashboardTabs";

describe("HostDashboardTabs", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders all 5 dashboard tabs in a responsive grid with pending badge and switches selection", () => {
    const onSelect = vi.fn();

    render(() => {
      const [active, setActive] = createSignal<HostDashboardTabKey>("overview");
      return (
        <HostDashboardTabs
          active={active()}
          onSelect={(tab) => {
            setActive(tab);
            onSelect(tab);
          }}
          pendingChangeRequestsCount={2}
        />
      );
    });

    const tablist = screen.getByRole("tablist");
    expect(tablist.className).toContain("grid-cols-2");
    expect(tablist.className).toContain("sm:grid-cols-3");
    expect(tablist.className).toContain("lg:grid-cols-6");

    expect(
      screen.getByRole("tab", { name: /Overview & Listings/i }).getAttribute("aria-selected")
    ).toBe("true");
    expect(screen.getByRole("tab", { name: /Calendar.*2/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Earnings & Taxes/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Inbox & Auto-Messages/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Ad Manager/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /PMS & OwnerRez/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Calendar/i }));
    flush();

    expect(onSelect).toHaveBeenCalledWith("calendar");
    expect(screen.getByRole("tab", { name: /Calendar/i }).getAttribute("aria-selected")).toBe(
      "true"
    );
  });
});
