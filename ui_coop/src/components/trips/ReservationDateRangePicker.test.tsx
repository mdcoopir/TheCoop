import { createSignal } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import ReservationDateRangePicker from "./ReservationDateRangePicker";

describe("ReservationDateRangePicker", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows 2 months anchored to the reservation, disables other blocks, and lets the guest select a new range", async () => {
    const Wrapper = () => {
      const [checkIn, setCheckIn] = createSignal<string | null>("2027-06-10");
      const [checkOut, setCheckOut] = createSignal<string | null>("2027-06-14");
      return (
        <ReservationDateRangePicker
          checkIn={checkIn()}
          checkOut={checkOut()}
          currentCheckIn="2027-06-10"
          currentCheckOut="2027-06-14"
          blockedRanges={[
            {
              id: "blk-other",
              blockedDates: "[2027-06-20,2027-06-23)",
              reason: "BOOKED",
              externalSource: "AIRBNB",
            },
          ]}
          onChange={(nextIn, nextOut) => {
            setCheckIn(nextIn);
            setCheckOut(nextOut);
          }}
        />
      );
    };

    render(() => <Wrapper />);

    // Displays June 2027 and July 2027 side by side
    expect(screen.getByRole("heading", { name: "June 2027" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "July 2027" })).toBeTruthy();
    expect(screen.getByText("06-10-2027")).toBeTruthy();
    expect(screen.getByText("06-14-2027")).toBeTruthy();

    // Another booking's dates (June 20) are disabled with Airbnb tooltip
    const day20Buttons = screen.getAllByRole("button", { name: "20" });
    const june20 = day20Buttons[0] as HTMLButtonElement;
    expect(june20.disabled).toBe(true);
    expect(june20.title).toContain("Airbnb");

    // Current reservation's dates (June 12) remain clickable so guest can shift stay
    const day12Buttons = screen.getAllByRole("button", { name: "12" });
    const day16Buttons = screen.getAllByRole("button", { name: "16" });
    expect((day12Buttons[0] as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(day12Buttons[0]!);
    await waitFor(() => {
      expect(screen.getByText("Select check-out")).toBeTruthy();
    });

    fireEvent.click(day16Buttons[0]!);
    await waitFor(() => {
      expect(screen.getByText("06-12-2027")).toBeTruthy();
      expect(screen.getByText("06-16-2027")).toBeTruthy();
      expect(screen.getByRole("button", { name: /Reset Dates/i })).toBeTruthy();
    });

    // Reset Dates restores original reservation dates
    fireEvent.click(screen.getByRole("button", { name: /Reset Dates/i }));
    await waitFor(() => {
      expect(screen.getByText("06-10-2027")).toBeTruthy();
      expect(screen.getByText("06-14-2027")).toBeTruthy();
    });
  });
});
