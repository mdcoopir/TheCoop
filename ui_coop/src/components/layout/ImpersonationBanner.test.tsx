import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import ImpersonationBanner from "./ImpersonationBanner";

const mockStopImpersonation = vi.fn().mockResolvedValue(undefined);
let mockImpersonation: {
  active: boolean;
  actor: { id: string; email: string; firstName: string; lastName: string };
} | null = null;
let mockUser: {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: "GUEST" | "HOST" | "BOTH" | "ADMIN";
} | null = null;

vi.mock("~/lib/auth-context", () => ({
  useAuth: () => ({
    user: () => mockUser,
    impersonation: () => mockImpersonation,
    stopImpersonation: mockStopImpersonation,
  }),
}));

describe("ImpersonationBanner", () => {
  afterEach(() => {
    cleanup();
    mockStopImpersonation.mockClear();
    mockImpersonation = null;
    mockUser = null;
  });

  it("stays hidden when not impersonating", () => {
    mockUser = {
      id: "admin-1",
      email: "admin@test.com",
      firstName: "Admin",
      lastName: "User",
      role: "ADMIN",
    };
    render(() => <ImpersonationBanner />);
    expect(screen.queryByText(/Test Impersonation/i)).toBeNull();
  });

  it("displays target user, admin email, and calls stopImpersonation when clicking End Impersonation", () => {
    mockUser = {
      id: "guest-1",
      email: "jane@example.com",
      firstName: "Jane",
      lastName: "Doe",
      role: "HOST",
    };
    mockImpersonation = {
      active: true,
      actor: {
        id: "admin-1",
        email: "admin@test.com",
        firstName: "Admin",
        lastName: "User",
      },
    };

    render(() => <ImpersonationBanner />);
    expect(screen.getByText(/Test Impersonation/i)).toBeTruthy();
    expect(screen.getByText(/Jane Doe/i)).toBeTruthy();
    expect(screen.getByText(/jane@example\.com/i)).toBeTruthy();
    expect(screen.getByText(/admin@test\.com/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /End Impersonation/i }));
    expect(mockStopImpersonation).toHaveBeenCalledTimes(1);
  });
});
