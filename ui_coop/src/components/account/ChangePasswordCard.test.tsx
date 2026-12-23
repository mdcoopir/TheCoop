import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import ChangePasswordCard from "./ChangePasswordCard";

describe("ChangePasswordCard", () => {
  afterEach(() => {
    cleanup();
  });

  it("validates matching and minimum length, then updates password for email/password accounts", async () => {
    const onUpdatePassword = vi.fn(async () => {});
    const onSendResetEmail = vi.fn(async () => {});

    render(() => (
      <ChangePasswordCard
        firebaseUser={{
          email: "host@example.com",
          providerData: [{ providerId: "password" } as any],
        }}
        onUpdatePassword={onUpdatePassword}
        onSendResetEmail={onSendResetEmail}
      />
    ));

    const currentInput = screen.getByLabelText(/Current Password/i, { selector: "input" });
    const newInput = screen.getByLabelText(/New Password \(12\+ chars\)/i, { selector: "input" });
    const confirmInput = screen.getByLabelText(/Confirm New Password/i, { selector: "input" });
    const submitBtn = screen.getByRole("button", { name: /Update Password/i });

    // Weak password check (missing complexity/length)
    fireEvent.input(currentInput, { target: { value: "OldPass123!" } });
    fireEvent.input(newInput, { target: { value: "weakpass" } });
    fireEvent.input(confirmInput, { target: { value: "weakpass" } });
    flush();
    fireEvent.click(submitBtn);
    flush();

    expect(onUpdatePassword).not.toHaveBeenCalled();
    expect(screen.getByText(/Password needs:/i)).toBeTruthy();

    // Mismatch check
    fireEvent.input(newInput, { target: { value: "NewPass#2027" } });
    fireEvent.input(confirmInput, { target: { value: "Different#2027" } });
    flush();
    fireEvent.click(submitBtn);
    flush();

    expect(onUpdatePassword).not.toHaveBeenCalled();
    expect(screen.getByText(/New passwords do not match/i)).toBeTruthy();

    // Valid change
    fireEvent.input(confirmInput, { target: { value: "NewPass#2027" } });
    flush();
    fireEvent.click(submitBtn);
    flush();

    await waitFor(() => {
      expect(onUpdatePassword).toHaveBeenCalledWith("OldPass123!", "NewPass#2027");
      expect(screen.getByText(/Your password has been updated/i)).toBeTruthy();
    });

    // Reset email shortcut works
    fireEvent.click(screen.getByRole("button", { name: /Forgot current password/i }));
    await waitFor(() => {
      expect(onSendResetEmail).toHaveBeenCalledWith("host@example.com");
      expect(screen.getByText(/Password reset email sent to host@example\.com/i)).toBeTruthy();
    });
  });

  it("shows Google sign-in guidance and password setup email button for Google-only accounts", async () => {
    const onSendResetEmail = vi.fn(async () => {});

    render(() => (
      <ChangePasswordCard
        firebaseUser={{
          email: "googleuser@example.com",
          providerData: [{ providerId: "google.com" } as any],
        }}
        onSendResetEmail={onSendResetEmail}
      />
    ));

    expect(screen.queryByLabelText(/Current Password/i)).toBeNull();
    expect(screen.getByText(/You currently sign in with/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Send Password Setup Email/i }));
    await waitFor(() => {
      expect(onSendResetEmail).toHaveBeenCalledWith("googleuser@example.com");
    });
  });

  it("maps Firebase wrong-password errors cleanly", async () => {
    const onUpdatePassword = vi.fn(async () => {
      throw Object.assign(new Error("Invalid"), { code: "auth/invalid-credential" });
    });

    render(() => (
      <ChangePasswordCard
        firebaseUser={{
          email: "host@example.com",
          providerData: [{ providerId: "password" } as any],
        }}
        onUpdatePassword={onUpdatePassword}
      />
    ));

    fireEvent.input(screen.getByLabelText(/Current Password/i, { selector: "input" }), {
      target: { value: "WrongPass123" },
    });
    fireEvent.input(screen.getByLabelText(/New Password \(12\+ chars\)/i, { selector: "input" }), {
      target: { value: "BetterPass#2027" },
    });
    fireEvent.input(screen.getByLabelText(/Confirm New Password/i, { selector: "input" }), {
      target: { value: "BetterPass#2027" },
    });
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Update Password/i }));
    await waitFor(() => {
      expect(screen.getByText(/Your current password is incorrect/i)).toBeTruthy();
    });
  });
});
