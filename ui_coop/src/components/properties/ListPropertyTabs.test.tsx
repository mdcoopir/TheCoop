import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import ListPropertyTabs, {
  type ListPropertyTabKey,
  type ListPropertyTabStatusMap,
} from "./ListPropertyTabs";

describe("ListPropertyTabs", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders all 6 property listing tabs with missing-info indicators, calendar & photo badges, and updates selection", () => {
    const onSelect = vi.fn();
    const tabStatus: ListPropertyTabStatusMap = {
      basics: { missingItems: ["Street Address", "Listing Headline (5+ chars)"] },
      space: { missingItems: [] },
      pricing: { missingItems: ["AI Minimum Price Floor"] },
      policies: { missingItems: [] },
      photos: { missingItems: [] },
    };

    render(() => {
      const [active, setActive] = createSignal<ListPropertyTabKey>("basics");
      return (
        <ListPropertyTabs
          active={active()}
          onSelect={(tab) => {
            setActive(tab);
            onSelect(tab);
          }}
          photoCount={4}
          calendarBlockCount={2}
          tabStatus={tabStatus}
        />
      );
    });

    const tablist = screen.getByRole("tablist");
    expect(tablist.className).toContain("grid-cols-2");
    expect(tablist.className).toContain("sm:grid-cols-3");
    expect(tablist.className).toContain("lg:grid-cols-6");

    const basicsTab = screen.getByRole("tab", { name: /1\..*Location & Details/i });
    expect(basicsTab.getAttribute("aria-selected")).toBe("true");
    expect(basicsTab.getAttribute("title")).toContain("Street Address");
    expect(screen.getByText(/Needs info on this tab:/i)).toBeTruthy();
    expect(screen.getByText(/Street Address · Listing Headline \(5\+ chars\)/i)).toBeTruthy();

    expect(screen.getByRole("tab", { name: /2\..*Space & Amenities/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /3\..*1.*Pricing & Fees/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /4\..*2.*Calendar/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /5\..*Policies & Sync/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /6\..*4.*Photos/i })).toBeTruthy();

    // Switch to Pricing tab -> helper strip updates to Pricing's missing item
    fireEvent.click(screen.getByRole("tab", { name: /3\..*Pricing & Fees/i }));
    flush();

    expect(onSelect).toHaveBeenCalledWith("pricing");
    expect(screen.getByText(/AI Minimum Price Floor/i)).toBeTruthy();

    // Switch to Calendar tab -> missing-info strip disappears
    fireEvent.click(screen.getByRole("tab", { name: /4\..*Calendar/i }));
    flush();
    expect(onSelect).toHaveBeenCalledWith("calendar");
    expect(screen.queryByText(/Needs info on this tab:/i)).toBeNull();
  });
});
