import { afterEach, describe, expect, it, vi } from "vitest";
import { flush } from "solid-js";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import AdminDiscountsAndGroupsSection from "./AdminDiscountsAndGroupsSection";

describe("AdminDiscountsAndGroupsSection", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("saves 100% per-email fee discounts and creates admin-only user groups with custom rules", async () => {
    let savedUserDiscountBody: any = null;
    let createdGroupBody: any = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();

      if (url.endsWith("/api/admin/user-discounts") && method === "GET") {
        return new Response(JSON.stringify({ discounts: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/admin/user-groups") && method === "GET") {
        return new Response(JSON.stringify({ groups: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/admin/user-discounts") && method === "PUT") {
        savedUserDiscountBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            discount: {
              id: "disc-1",
              ...savedUserDiscountBody,
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.endsWith("/api/admin/user-groups") && method === "POST") {
        createdGroupBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(
          JSON.stringify({
            group: {
              id: "grp-1",
              name: createdGroupBody.name,
              description: createdGroupBody.description,
              bookingServiceFeeDiscountPercent: createdGroupBody.bookingServiceFeeDiscountPercent,
              premiumMembershipDiscountPercent: createdGroupBody.premiumMembershipDiscountPercent,
              featuredPropertyDiscountPercent: createdGroupBody.featuredPropertyDiscountPercent,
              adCampaignDiscountPercent: createdGroupBody.adCampaignDiscountPercent,
              members: (createdGroupBody.memberEmails ?? []).map((email: string, i: number) => ({
                id: `mem-${i}`,
                groupId: "grp-1",
                email,
                createdAt: new Date().toISOString(),
              })),
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ error: "Not mocked" }), { status: 404 });
    });

    render(() => <AdminDiscountsAndGroupsSection getIdToken={async () => "admin-token"} />);

    await waitFor(() => {
      expect(screen.getByText(/Individual User Fee Discounts/i)).toBeInTheDocument();
    });

    // 1. Save a 100% per-email fee discount
    const emailInput = screen.getByPlaceholderText("user@example.com") as HTMLInputElement;
    emailInput.value = "founder@example.com";
    fireEvent.input(emailInput);
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Save User Fee Discount/i }));
    flush();

    await waitFor(() => {
      expect(screen.getByText("founder@example.com")).toBeInTheDocument();
    });
    expect(savedUserDiscountBody).toMatchObject({
      email: "founder@example.com",
      bookingServiceFeeDiscountPercent: 100,
      premiumMembershipDiscountPercent: 100,
      featuredPropertyDiscountPercent: 100,
      adCampaignDiscountPercent: 100,
    });

    // 2. Create an admin-only user group with initial members
    const groupNameInput = screen.getByPlaceholderText(
      /Founders & Family/i
    ) as HTMLInputElement;
    groupNameInput.value = "Beta Hosts";
    fireEvent.input(groupNameInput);

    const emailsBox = screen.getByPlaceholderText(
      "alice@example.com, bob@example.com"
    ) as HTMLTextAreaElement;
    emailsBox.value = "host1@example.com, host2@example.com";
    fireEvent.input(emailsBox);
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Set All Group Rules to 100%/i }));
    flush();

    fireEvent.click(screen.getByRole("button", { name: /Create User Group/i }));
    flush();

    await waitFor(() => {
      expect(screen.getByText("Beta Hosts")).toBeInTheDocument();
    });
    expect(createdGroupBody).toMatchObject({
      name: "Beta Hosts",
      bookingServiceFeeDiscountPercent: 100,
      memberEmails: ["host1@example.com", "host2@example.com"],
    });
    expect(screen.getByText("host1@example.com")).toBeInTheDocument();
    expect(screen.getByText("host2@example.com")).toBeInTheDocument();
  });
});
