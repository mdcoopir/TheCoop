import { afterEach, describe, expect, it, vi } from "vitest";
import { getApiBaseUrl } from "./api-config";

describe("getApiBaseUrl", () => {
  afterEach(() => {
    delete window.__APP_CONFIG__;
    vi.unstubAllEnvs();
  });

  it("prefers the runtime URL over the build-time URL", () => {
    window.__APP_CONFIG__ = { VITE_API_URL: "https://runtime.example/" };
    vi.stubEnv("VITE_API_URL", "https://build.example");

    expect(getApiBaseUrl()).toBe("https://runtime.example");
  });

  it("uses the Vite environment URL when runtime config is absent", () => {
    vi.stubEnv("VITE_API_URL", "http://localhost:3001/");

    expect(getApiBaseUrl()).toBe("http://localhost:3001");
  });
});
