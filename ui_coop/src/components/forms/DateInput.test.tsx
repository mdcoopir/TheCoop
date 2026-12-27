import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { captureArtifact, expectNoDiagnostics } from "@solidjs/diagnostics";
import DateInput from "./DateInput";

describe("DateInput", () => {
  afterEach(() => {
    cleanup();
  });

  it("supports typing US dates, picking from the calendar dropdown, enforcing min/max, and clearing without Solid diagnostics", async () => {
    const { artifact } = await captureArtifact(
      () => {
        const Wrapper = () => {
          const [date, setDate] = createSignal("");
          return (
            <DateInput
              ariaLabel="Start Date"
              value={date()}
              min="2026-01-01"
              max="2028-12-31"
              onChange={setDate}
            />
          );
        };

        render(() => <Wrapper />);

        const input = screen.getByRole("textbox", { name: "Start Date" }) as HTMLInputElement;

        // Typing a valid slash date opens calendar, syncs value, and normalizes on blur
        fireEvent.focus(input);
        flush();
        expect(screen.getByRole("dialog")).toBeTruthy();

        fireEvent.input(input, { target: { value: "7/4/2027" } });
        flush();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getByRole("button", { name: "2027-07-04" }).getAttribute("aria-pressed")).toBe(
          "true"
        );

        fireEvent.blur(input);
        flush();
        expect(input.value).toBe("07-04-2027");

        // Clicking a calendar day updates input and closes dialog
        fireEvent.click(screen.getByRole("button", { name: "2027-07-10" }));
        flush();
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(input.value).toBe("07-10-2027");

        // Rejects date outside min/max bounds
        fireEvent.input(input, { target: { value: "05-01-2025" } });
        flush();
        expect(screen.getByRole("alert").textContent).toMatch(/on or after 01-01-2026/i);

        // Clear button resets date and error
        fireEvent.click(screen.getByRole("button", { name: /clear date/i }));
        flush();
        expect(input.value).toBe("");
        expect(screen.queryByRole("alert")).toBeNull();
      },
      { scenario: "date-input" }
    );

    expectNoDiagnostics(artifact, { allow: ["HOT_SCOPE_TIME"] });
  });
});
