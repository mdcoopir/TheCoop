import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import AdminUsersRolesSection from "./AdminUsersRolesSection";

describe("AdminUsersRolesSection", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("lets admins update a user's primary role and Impersonate User role", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/admin/users?") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            impersonationEnvironmentEnabled: true,
            users: [
              {
                id: "u-tester",
                email: "tester@example.com",
                firstName: "Taylor",
                lastName: "QA",
                role: "GUEST",
                canImpersonateUsers: false,
                tier: "FREE",
                emailVerified: true,
                phoneVerified: true,
                city: "Austin",
                stateProvince: "TX",
                createdAt: "2026-12-01T00:00:00.000Z",
                isSelf: false,
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.includes("/api/admin/users/u-tester/roles") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as {
          role: string;
          canImpersonateUsers: boolean;
        };
        return new Response(
          JSON.stringify({
            user: {
              id: "u-tester",
              email: "tester@example.com",
              firstName: "Taylor",
              lastName: "QA",
              role: body.role,
              canImpersonateUsers: body.canImpersonateUsers,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response("{}", { status: 404 });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(() => <AdminUsersRolesSection getIdToken={async () => "admin-token"} />);

    await waitFor(() => {
      expect(screen.getByText(/Taylor QA/i)).toBeTruthy();
    });

    const roleSelect = screen.getByLabelText(
      /Account role for tester@example\.com/i
    ) as HTMLSelectElement;
    const impCheckbox = screen.getByLabelText(
      /Impersonate User role for tester@example\.com/i
    ) as HTMLInputElement;

    fireEvent.change(roleSelect, { target: { value: "HOST" } });
    fireEvent.click(impCheckbox);
    flush();

    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Saved!/i })).toBeTruthy();
    });

    const patchCall = fetchMock.mock.calls.find(
      ([u, i]) => String(u).includes("/roles") && i?.method === "PATCH"
    );
    expect(patchCall).toBeTruthy();
    expect(JSON.parse(String(patchCall?.[1]?.body))).toEqual({
      role: "HOST",
      canImpersonateUsers: true,
    });
  });
});
