import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IMPERSONATE_HEADER,
  getStoredImpersonationUserId,
  installImpersonationFetchInterceptor,
  setStoredImpersonationUserId,
} from "./impersonation";

describe("impersonation client helpers", () => {
  afterEach(() => {
    setStoredImpersonationUserId(null);
    vi.restoreAllMocks();
  });

  it("stores and clears impersonation target user ID in sessionStorage", () => {
    expect(getStoredImpersonationUserId()).toBeNull();
    setStoredImpersonationUserId("11111111-1111-4111-8111-111111111111");
    expect(getStoredImpersonationUserId()).toBe("11111111-1111-4111-8111-111111111111");
    setStoredImpersonationUserId(null);
    expect(getStoredImpersonationUserId()).toBeNull();
  });

  it("injects X-Impersonate-User-Id on non-admin API requests only", async () => {
    const spyFetch = vi.fn().mockResolvedValue(new Response("{}"));
    const prevFetch = window.fetch;
    window.fetch = spyFetch as unknown as typeof window.fetch;

    let activeTarget: string | null = "22222222-2222-4222-8222-222222222222";
    const restore = installImpersonationFetchInterceptor(
      () => "https://api.example.test",
      () => activeTarget
    );

    try {
      // Standard API request -> header injected
      await window.fetch("https://api.example.test/api/trips/mine", {
        headers: { Authorization: "Bearer tok" },
      });
      const firstInit = spyFetch.mock.calls[0]?.[1] as RequestInit;
      expect(new Headers(firstInit.headers).get(IMPERSONATE_HEADER)).toBe(
        "22222222-2222-4222-8222-222222222222"
      );

      // Admin & impersonation control endpoints -> header NOT injected
      await window.fetch("https://api.example.test/api/admin/users", {
        headers: { Authorization: "Bearer tok" },
      });
      const secondInit = spyFetch.mock.calls[1]?.[1] as RequestInit;
      expect(new Headers(secondInit?.headers).get(IMPERSONATE_HEADER)).toBeNull();

      await window.fetch("https://api.example.test/api/impersonation/users", {
        headers: { Authorization: "Bearer tok" },
      });
      const impInit = spyFetch.mock.calls[2]?.[1] as RequestInit;
      expect(new Headers(impInit?.headers).get(IMPERSONATE_HEADER)).toBeNull();

      // External non-API URL -> header NOT injected
      await window.fetch("https://storage.googleapis.com/bucket/img.png");
      expect(spyFetch.mock.calls[3]?.[1]).toBeUndefined();

      // When impersonation stops -> header NOT injected
      activeTarget = null;
      await window.fetch("https://api.example.test/api/trips/mine", {
        headers: { Authorization: "Bearer tok" },
      });
      const fifthInit = spyFetch.mock.calls[4]?.[1] as RequestInit;
      expect(new Headers(fifthInit?.headers).get(IMPERSONATE_HEADER)).toBeNull();
    } finally {
      restore();
      window.fetch = prevFetch;
    }
  });
});
