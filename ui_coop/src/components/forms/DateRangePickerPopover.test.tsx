import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import DateRangePickerPopover from "./DateRangePickerPopover";

function addDaysIso(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toUsDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${m}-${d}-${y}`;
}

describe("DateRangePickerPopover", () => {
  afterEach(() => {
    cleanup();
  });

  it("opens a 2-month range calendar, disables past dates, selects a range, and closes automatically", () => {
    const startIso = addDaysIso(2);
    const endIso = addDaysIso(5);
    const yesterdayIso = addDaysIso(-1);

    const Wrapper = () => {
      const [checkIn, setCheckIn] = createSignal("");
      const [checkOut, setCheckOut] = createSignal("");
      return (
        <DateRangePickerPopover
          checkIn={checkIn()}
          checkOut={checkOut()}
          onChange={(nextIn, nextOut) => {
            setCheckIn(nextIn);
            setCheckOut(nextOut);
          }}
        />
      );
    };

    render(() => <Wrapper />);

    expect(screen.queryByRole("dialog")).toBeNull();

    // Open popover via trigger button
    fireEvent.click(screen.getByRole("button", { name: /choose check-in and check-out dates/i }));
    flush();

    expect(screen.getByRole("dialog")).toBeTruthy();

    // Yesterday (if in the currently displayed month) must be disabled
    const yesterdayBtn = screen.queryByRole("button", { name: yesterdayIso }) as
      | HTMLButtonElement
      | null;
    if (yesterdayBtn) {
      expect(yesterdayBtn.disabled).toBe(true);
    }

    // Select check-in -> stays open and prompts for check-out
    fireEvent.click(screen.getByRole("button", { name: startIso }));
    flush();

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/select check-out/i)).toBeTruthy();
    expect(screen.getByText(toUsDate(startIso))).toBeTruthy();

    // Select check-out -> updates trigger with both dates + nights badge and closes popover
    fireEvent.click(screen.getByRole("button", { name: endIso }));
    flush();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(toUsDate(startIso))).toBeTruthy();
    expect(screen.getByText(toUsDate(endIso))).toBeTruthy();
    expect(screen.getByText("3n")).toBeTruthy();

    // Clear dates button resets both dates
    fireEvent.click(screen.getByRole("button", { name: /clear dates/i }));
    flush();

    expect(screen.queryByText(toUsDate(startIso))).toBeNull();
    expect(screen.getAllByText("Add date")).toHaveLength(2);
  });

  it("closes on Escape and restarts range selection when clicking a date before check-in without Solid diagnostics", async () => {
    const firstIso = addDaysIso(6);
    const earlierIso = addDaysIso(3);
    const endIso = addDaysIso(5);

    const { artifact } = await captureArtifact(
      () => {
        const Wrapper = () => {
          const [checkIn, setCheckIn] = createSignal("");
          const [checkOut, setCheckOut] = createSignal("");
          return (
            <DateRangePickerPopover
              checkIn={checkIn()}
              checkOut={checkOut()}
              onChange={(nextIn, nextOut) => {
                setCheckIn(nextIn);
                setCheckOut(nextOut);
              }}
            />
          );
        };

        render(() => <Wrapper />);

        fireEvent.click(screen.getByRole("button", { name: /choose check-in and check-out dates/i }));
        flush();

        // Pick day 6, then click earlier day 3 -> becomes new check-in
        fireEvent.click(screen.getByRole("button", { name: firstIso }));
        flush();
        fireEvent.click(screen.getByRole("button", { name: earlierIso }));
        flush();
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(screen.getByText(toUsDate(earlierIso))).toBeTruthy();

        // Press Escape -> closes popover
        fireEvent.keyDown(document, { key: "Escape" });
        flush();
        expect(screen.queryByRole("dialog")).toBeNull();

        // Re-open -> completes range with day 5
        fireEvent.click(screen.getByRole("button", { name: /choose check-in and check-out dates/i }));
        flush();
        fireEvent.click(screen.getByRole("button", { name: endIso }));
        flush();
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(screen.getByText(toUsDate(endIso))).toBeTruthy();
      },
      { scenario: "date-range-picker-popover" }
    );

    expectNoDiagnostics(artifact);
  });
});
