import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { RichTextEditor } from "./RichTextEditor";

describe("RichTextEditor", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("defaults text alignment to left in both the toolbar and editor canvas", () => {
    render(() => (
      <RichTextEditor
        value="<p>Welcome to our home</p>"
        onChange={vi.fn()}
        ariaLabel="Listing description"
      />
    ));
    flush();

    const alignLeftBtn = screen.getByRole("button", { name: "Align left" });
    const alignCenterBtn = screen.getByRole("button", { name: "Align center" });
    const alignRightBtn = screen.getByRole("button", { name: "Align right" });

    expect(alignLeftBtn).toHaveAttribute("aria-pressed", "true");
    expect(alignCenterBtn).toHaveAttribute("aria-pressed", "false");
    expect(alignRightBtn).toHaveAttribute("aria-pressed", "false");

    const textbox = screen.getByRole("textbox", { name: "Listing description" });
    expect(textbox).toHaveClass("text-left");
    const paragraph = textbox.querySelector("p");
    expect(paragraph).toHaveStyle({ textAlign: "left" });
  });
});
