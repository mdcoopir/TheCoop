import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import AdminConsoleTabs, { type AdminConsoleTabKey } from "./AdminConsoleTabs";

describe("AdminConsoleTabs", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders admin tabs with count badges, hides test tools unless enabled, and switches active tab", () => {
    const onSelect = vi.fn();

    render(() => {
      const [active, setActive] = createSignal<AdminConsoleTabKey>("pricing");
      return (
        <AdminConsoleTabs
          active={active()}
          onSelect={(tab) => {
            setActive(tab);
            onSelect(tab);
          }}
          pendingAdsCount={3}
          knowledgeDocsCount={7}
          showTestTools={false}
        />
      );
    });

    const tablist = screen.getByRole("tablist");
    expect(tablist.className).toContain("grid-cols-2");
    expect(tablist.className).toContain("sm:grid-cols-3");
    expect(tablist.className).toContain("lg:grid-cols-4");

    expect(screen.getByRole("tab", { name: /Platform Pricing/i }).getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(screen.getByRole("tab", { name: /Platform Finance/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Tax & 1099/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Discounts & Groups/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /System Banners/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Cancellation Policies/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Ad Moderation.*3/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /AI Knowledge Base.*7/i })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /Test Tools/i })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Ad Moderation/i }));
    flush();

    expect(onSelect).toHaveBeenCalledWith("ads");
    expect(screen.getByRole("tab", { name: /Ad Moderation/i }).getAttribute("aria-selected")).toBe(
      "true"
    );

    fireEvent.click(screen.getByRole("tab", { name: /Platform Finance/i }));
    flush();
    expect(onSelect).toHaveBeenCalledWith("finance");

    fireEvent.click(screen.getByRole("tab", { name: /Tax & 1099/i }));
    flush();
    expect(onSelect).toHaveBeenCalledWith("tax");
  });

  it("shows Test Tools tab when showTestTools is true", () => {
    render(() => (
      <AdminConsoleTabs active="tools" onSelect={vi.fn()} showTestTools={true} />
    ));

    const tab = screen.getByRole("tab", { name: /Test Tools/i });
    expect(tab.getAttribute("aria-selected")).toBe("true");
  });
});
