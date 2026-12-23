import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildPublicCdnUrlFromBase,
  extensionFromContentType,
  extractGcsObjectPath,
} from "../src/lib/storage-url.js";

describe("storage-url helpers", () => {
  const bucketName = "coop-media-vmp-test-517517";
  const gcsCdnBase = `https://storage.googleapis.com/${bucketName}`;

  it("strips the bucket prefix from path-style GCS CDN URLs", () => {
    const url = `${gcsCdnBase}/properties/prop-123/photo-456.webp`;
    assert.equal(
      extractGcsObjectPath(url, { cdnBaseUrl: gcsCdnBase, bucketName }),
      "properties/prop-123/photo-456.webp"
    );
  });

  it("extracts object paths from custom CDN domains", () => {
    const url = "https://cdn.thecoop.app/properties/prop-123/photo-456.jpg";
    assert.equal(
      extractGcsObjectPath(url, {
        cdnBaseUrl: "https://cdn.thecoop.app/",
        bucketName,
      }),
      "properties/prop-123/photo-456.jpg"
    );
  });

  it("falls back to path-style GCS URLs when CDN_BASE_URL uses a custom domain", () => {
    const legacyUrl = `https://storage.googleapis.com/${bucketName}/ads/user-1/banner.png`;
    assert.equal(
      extractGcsObjectPath(legacyUrl, {
        cdnBaseUrl: "https://cdn.thecoop.app",
        bucketName,
      }),
      "ads/user-1/banner.png"
    );
  });

  it("extracts object paths from virtual-hosted GCS URLs", () => {
    const url = `https://${bucketName}.storage.googleapis.com/properties/p1/img.avif`;
    assert.equal(
      extractGcsObjectPath(url, {
        cdnBaseUrl: "https://cdn.thecoop.app",
        bucketName,
      }),
      "properties/p1/img.avif"
    );
  });

  it("decodes URI-encoded object paths", () => {
    const url = `${gcsCdnBase}/properties/p1/my%20photo.jpg`;
    assert.equal(
      extractGcsObjectPath(url, { cdnBaseUrl: gcsCdnBase, bucketName }),
      "properties/p1/my photo.jpg"
    );
  });

  it("returns null for unrelated domains, other buckets, invalid URLs, or path traversal", () => {
    assert.equal(
      extractGcsObjectPath("https://example.com/properties/p1/img.jpg", {
        cdnBaseUrl: gcsCdnBase,
        bucketName,
      }),
      null
    );
    assert.equal(
      extractGcsObjectPath("https://storage.googleapis.com/other-bucket/img.jpg", {
        cdnBaseUrl: gcsCdnBase,
        bucketName,
      }),
      null
    );
    assert.equal(
      extractGcsObjectPath("not-a-valid-url", {
        cdnBaseUrl: gcsCdnBase,
        bucketName,
      }),
      null
    );
    assert.equal(
      extractGcsObjectPath(`${gcsCdnBase}/properties/%2e%2e/secret.jpg`, {
        cdnBaseUrl: gcsCdnBase,
        bucketName,
      }),
      null
    );
  });

  it("builds public CDN URLs without duplicate slashes", () => {
    assert.equal(
      buildPublicCdnUrlFromBase(`${gcsCdnBase}/`, "/properties/p1/a.jpg"),
      `${gcsCdnBase}/properties/p1/a.jpg`
    );
  });

  it("maps MIME types to file extensions", () => {
    assert.equal(extensionFromContentType("image/jpeg"), "jpg");
    assert.equal(extensionFromContentType("image/webp"), "webp");
    assert.equal(extensionFromContentType("application/octet-stream"), "bin");
  });
});
