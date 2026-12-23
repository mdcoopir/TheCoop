import { render, fireEvent } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { describe, expect, test } from "vitest";
import "@testing-library/jest-dom/vitest";
import PasswordInput from "./PasswordInput";

describe("<PasswordInput />", () => {
  test("toggles between masked password and visible plain text", () => {
    const [val, setVal] = createSignal("s3cr3t!");
    const { container, getByRole } = render(() => (
      <PasswordInput value={val()} onInput={setVal} />
    ));

    const input = container.querySelector("input")!;
    const toggle = getByRole("button", { name: "Show password" });

    expect(input).toHaveAttribute("type", "password");
    expect(toggle).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(toggle);
    flush();

    expect(input).toHaveAttribute("type", "text");
    expect(toggle).toHaveAttribute("aria-label", "Hide password");
    expect(toggle).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(toggle);
    flush();

    expect(input).toHaveAttribute("type", "password");
    expect(toggle).toHaveAttribute("aria-label", "Show password");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
  });
});
