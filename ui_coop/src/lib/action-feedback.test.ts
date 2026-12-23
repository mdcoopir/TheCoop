import { describe, expect, it, vi, afterEach } from "vitest";
import { createRoot, flush } from "solid-js";
import { createActionFeedback, type ActionFeedbackController } from "./action-feedback";

describe("createActionFeedback", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("toggles idle -> pending -> done and resets back to idle after duration", () => {
    vi.useFakeTimers();

    let fb!: ActionFeedbackController;
    const dispose = createRoot((d) => {
      fb = createActionFeedback(2000);
      return d;
    });

    try {
      const labels = { idle: "Save Profile", pending: "Saving...", done: "Saved!" };

      expect(fb.isDone("profile")).toBe(false);
      expect(fb.label(false, labels, "profile")).toBe("Save Profile");
      expect(fb.label(true, labels, "profile")).toBe("Saving...");

      fb.markDone("profile");
      flush();
      expect(fb.isDone("profile")).toBe(true);
      expect(fb.label(false, labels, "profile")).toBe("Saved!");

      vi.advanceTimersByTime(1999);
      flush();
      expect(fb.isDone("profile")).toBe(true);

      vi.advanceTimersByTime(1);
      flush();
      expect(fb.isDone("profile")).toBe(false);
      expect(fb.label(false, labels, "profile")).toBe("Save Profile");
    } finally {
      dispose();
    }
  });

  it("tracks multiple independent button keys without interfering", () => {
    vi.useFakeTimers();

    let fb!: ActionFeedbackController;
    const dispose = createRoot((d) => {
      fb = createActionFeedback(1500);
      return d;
    });

    try {
      fb.markDone("save");
      flush();
      vi.advanceTimersByTime(800);
      fb.markDone("sync");
      flush();

      expect(fb.isDone("save")).toBe(true);
      expect(fb.isDone("sync")).toBe(true);

      vi.advanceTimersByTime(700);
      flush();
      expect(fb.isDone("save")).toBe(false);
      expect(fb.isDone("sync")).toBe(true);

      fb.clear("sync");
      flush();
      expect(fb.isDone("sync")).toBe(false);
    } finally {
      dispose();
    }
  });
});
