import { test, expect, type Page } from "@playwright/test";

function attachErrorMonitors(page: Page) {
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  page.on("response", (response) => {
    if (response.status() >= 500) {
      serverErrors.push(`${response.status()} ${response.url()}`);
    }
  });

  return {
    assertClean() {
      expect(pageErrors, "Expected zero uncaught page errors").toEqual([]);
      expect(serverErrors, "Expected zero 5xx HTTP responses").toEqual([]);
    },
  };
}

test.describe("TheCoop UI Smoke Suite", () => {
  test("loads runtime-config.js and reaches a healthy API", async ({ page, request }) => {
    const configRes = await request.get("/runtime-config.js");
    expect(configRes.status()).toBe(200);

    await page.goto("/");
    const apiUrl = await page.evaluate(() => {
      const cfg = (window as unknown as { __APP_CONFIG__?: { VITE_API_URL?: string } })
        .__APP_CONFIG__;
      return cfg?.VITE_API_URL ?? "";
    });

    expect(apiUrl, "window.__APP_CONFIG__.VITE_API_URL should be set").toMatch(/^https?:\/\//);

    const healthRes = await request.get(`${apiUrl.replace(/\/+$/, "")}/health`);
    expect(healthRes.status()).toBe(200);
    const healthJson = (await healthRes.json()) as { status?: string; service?: string };
    expect(healthJson.status).toBe("ok");
    expect(healthJson.service).toBe("coop-api");
  });

  test("renders the home page hero, search bar, and featured stays without errors", async ({
    page,
  }) => {
    const monitor = attachErrorMonitors(page);

    await page.goto("/", { waitUntil: "networkidle" });

    await expect(
      page.getByRole("heading", { name: /find your next stay/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /featured stays/i })
    ).toBeVisible();
    await expect(page.getByPlaceholder(/sedona/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /^search$/i })).toBeVisible();

    monitor.assertClean();
  });

  test("submits destination search from the home hero to /search", async ({ page }) => {
    const monitor = attachErrorMonitors(page);

    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByPlaceholder(/sedona/i).fill("Sedona, AZ");
    await page.getByRole("button", { name: /^search$/i }).click();

    await expect(page).toHaveURL(/\/search\?.*city=Sedona/i);
    await page.waitForLoadState("networkidle");

    monitor.assertClean();
  });

  test("loads /search and navigates into a listing detail page when listings exist", async ({
    page,
  }) => {
    const monitor = attachErrorMonitors(page);

    await page.goto("/search", { waitUntil: "networkidle" });

    const listingLinks = page.locator('a[href^="/properties/"]:not([href="/properties/new"])');
    const count = await listingLinks.count();
    if (count > 0) {
      await listingLinks.first().click();
      await expect(page).toHaveURL(/\/properties\/[^/]+/);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("h1").first()).toBeVisible();
    }

    monitor.assertClean();
  });

  test("renders login and register flows cleanly", async ({ page }) => {
    const monitor = attachErrorMonitors(page);

    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
    await expect(page.getByPlaceholder("you@example.com")).toBeVisible();
    await expect(page.getByRole("button", { name: /^sign in$/i })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /continue with google/i })
    ).toBeVisible();

    await page.getByRole("link", { name: /create an account/i }).click();
    await expect(page).toHaveURL(/\/register/);
    await page.waitForLoadState("networkidle");

    monitor.assertClean();
  });

  test("blocks unauthenticated visitors from the /admin console controls", async ({ page }) => {
    const monitor = attachErrorMonitors(page);

    await page.goto("/admin", { waitUntil: "networkidle" });

    await expect(
      page.getByRole("heading", { name: /administrator access required/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /platform pricing/i })
    ).toHaveCount(0);

    monitor.assertClean();
  });

  test("signs in with E2E test credentials when configured", async ({ page }) => {
    const email = process.env.E2E_TEST_EMAIL;
    const password = process.env.E2E_TEST_PASSWORD;
    test.skip(
      !email || !password,
      "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD to run authenticated smoke tests"
    );

    const monitor = attachErrorMonitors(page);

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByPlaceholder("you@example.com").fill(email!);
    await page.locator('input[type="password"]').fill(password!);
    await page.getByRole("button", { name: /^sign in$/i }).click();

    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });

    const sessionKeys = await page.evaluate(() => ({
      startedAt: sessionStorage.getItem("coop.session.startedAt"),
      userUid: sessionStorage.getItem("coop.session.userUid"),
    }));
    expect(sessionKeys.startedAt).toBeTruthy();
    expect(sessionKeys.userUid).toBeTruthy();

    monitor.assertClean();
  });
});
