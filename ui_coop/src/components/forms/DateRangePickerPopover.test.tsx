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

function toSlashDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${Number(m)}/${Number(d)}/${y}`;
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

    // Open popover via calendar trigger button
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

    const checkInInput = screen.getByRole("textbox", { name: /check-in date/i }) as HTMLInputElement;
    const checkOutInput = screen.getByRole("textbox", { name: /check-out date/i }) as HTMLInputElement;

    // Select check-in -> stays open and prompts for check-out
    fireEvent.click(screen.getByRole("button", { name: startIso }));
    flush();

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/select check-out/i)).toBeTruthy();
    expect(checkInInput.value).toBe(toUsDate(startIso));

    // Select check-out -> updates inputs + nights badge and closes popover
    fireEvent.click(screen.getByRole("button", { name: endIso }));
    flush();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(checkInInput.value).toBe(toUsDate(startIso));
    expect(checkOutInput.value).toBe(toUsDate(endIso));
    expect(screen.getByText("3n")).toBeTruthy();

    // Clear dates button resets both dates
    fireEvent.click(screen.getByRole("button", { name: /clear dates/i }));
    flush();

    expect(checkInInput.value).toBe("");
    expect(checkOutInput.value).toBe("");
  });

  it("allows typing check-in and check-out dates directly, syncs the calendar, and validates invalid/past ranges", () => {
    const startIso = addDaysIso(40);
    const endIso = addDaysIso(44);
    const pastIso = addDaysIso(-5);

    let latestIn = "";
    let latestOut = "";

    const Wrapper = () => {
      const [checkIn, setCheckIn] = createSignal("");
      const [checkOut, setCheckOut] = createSignal("");
      return (
        <DateRangePickerPopover
          checkIn={checkIn()}
          checkOut={checkOut()}
          onChange={(nextIn, nextOut) => {
            latestIn = nextIn;
            latestOut = nextOut;
            setCheckIn(nextIn);
            setCheckOut(nextOut);
          }}
        />
      );
    };

    render(() => <Wrapper />);

    const checkInInput = screen.getByRole("textbox", { name: /check-in date/i }) as HTMLInputElement;
    const checkOutInput = screen.getByRole("textbox", { name: /check-out date/i }) as HTMLInputElement;

    // Focus opens the calendar dropdown
    fireEvent.focus(checkInInput);
    flush();
    expect(screen.getByRole("dialog")).toBeTruthy();

    // Rejects past date with an alert message
    fireEvent.input(checkInInput, { target: { value: toUsDate(pastIso) } });
    flush();
    expect(screen.getByRole("alert").textContent).toMatch(/cannot be in the past/i);
    expect(latestIn).toBe("");

    // Accepts slash-formatted US date (M/D/YYYY), jumps calendar to that month, and normalizes on blur
    fireEvent.input(checkInInput, { target: { value: toSlashDate(startIso) } });
    flush();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(latestIn).toBe(startIso);
    expect(screen.getByRole("button", { name: startIso }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.blur(checkInInput);
    flush();
    expect(checkInInput.value).toBe(toUsDate(startIso));

    // Rejects check-out on or before check-in
    fireEvent.input(checkOutInput, { target: { value: toUsDate(startIso) } });
    flush();
    expect(screen.getByRole("alert").textContent).toMatch(/after check-in/i);
    expect(latestOut).toBe("");

    // Accepts valid check-out date and updates nights badge
    fireEvent.input(checkOutInput, { target: { value: toUsDate(endIso) } });
    flush();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(latestOut).toBe(endIso);
    expect(screen.getByText("4n")).toBeTruthy();
    expect(screen.getByRole("button", { name: endIso }).getAttribute("aria-pressed")).toBe("true");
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

        const checkInInput = screen.getByRole("textbox", { name: /check-in date/i }) as HTMLInputElement;
        const checkOutInput = screen.getByRole("textbox", { name: /check-out date/i }) as HTMLInputElement;

        fireEvent.click(screen.getByRole("button", { name: /choose check-in and check-out dates/i }));
        flush();

        // Pick day 6, then click earlier day 3 -> becomes new check-in
        fireEvent.click(screen.getByRole("button", { name: firstIso }));
        flush();
        fireEvent.click(screen.getByRole("button", { name: earlierIso }));
        flush();
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(checkInInput.value).toBe(toUsDate(earlierIso));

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
        expect(checkOutInput.value).toBe(toUsDate(endIso));
      },
      { scenario: "date-range-picker-popover" }
    );

    expectNoDiagnostics(artifact);
  });
});
