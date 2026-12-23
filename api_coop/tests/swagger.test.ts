import "./helpers/setup-env.js";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.js";

describe("Swagger UI & OpenAPI spec", () => {
  it("serves OpenAPI 3.0 JSON at /api-docs.json and Swagger UI HTML at /api-docs/", async () => {
    const app = createApp();
    const server = app.listen(0);

    try {
      const { port } = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${port}`;

      const jsonRes = await fetch(`${baseUrl}/api-docs.json`);
      assert.equal(jsonRes.status, 200);
      const spec = (await jsonRes.json()) as {
        openapi: string;
        info: { title: string };
        components: { securitySchemes: Record<string, unknown> };
        paths: Record<string, unknown>;
      };
      assert.equal(spec.openapi, "3.0.3");
      assert.ok(spec.info.title.includes("Vacation Marketplace"));
      assert.ok(spec.components.securitySchemes.BearerAuth);
      assert.ok(spec.paths["/health"]);
      assert.ok(spec.paths["/api/properties/search"]);
      assert.ok(spec.paths["/api/properties/generate-copy"]);
      assert.ok(spec.paths["/api/properties/ai-pricing-agent/estimate"]);
      assert.ok(spec.paths["/api/admin/pricing"]);

      const uiRes = await fetch(`${baseUrl}/api-docs/`);
      assert.equal(uiRes.status, 200);
      const html = await uiRes.text();
      assert.ok(html.includes("swagger-ui"));
      assert.ok(html.includes("Vacation Marketplace API Docs"));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
