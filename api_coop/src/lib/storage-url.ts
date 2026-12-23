const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export function extensionFromContentType(contentType: string): string {
  return EXTENSION_BY_MIME[contentType] ?? "bin";
}

export function buildPublicCdnUrlFromBase(
  cdnBaseUrl: string,
  objectPath: string
): string {
  const base = cdnBaseUrl.replace(/\/+$/, "");
  const normalizedPath = objectPath.replace(/^\/+/, "");
  return `${base}/${normalizedPath}`;
}

export interface GcsUrlMatchOptions {
  cdnBaseUrl: string;
  bucketName: string;
}

/**
 * Extracts the bucket-relative GCS object path from a stored public/CDN URL.
 * Supports:
 * - Path-style GCS URLs: https://storage.googleapis.com/<bucket>/<objectPath>
 * - Virtual-hosted GCS URLs: https://<bucket>.storage.googleapis.com/<objectPath>
 * - Custom CDN base URLs: https://cdn.example.com/<objectPath> (or with a base prefix)
 *
 * Returns null if the URL does not belong to the configured CDN/bucket or is invalid.
 */
export function extractGcsObjectPath(
  storageUrl: string,
  options: GcsUrlMatchOptions
): string | null {
  // Reject literal or percent-encoded dot-segment traversal before WHATWG URL normalizes it
  if (/(?:^|\/)(?:\.|%2e){2}(?:\/|$|\?|#)/i.test(storageUrl)) {
    return null;
  }

  let url: URL;
  let cdnUrl: URL;
  try {
    url = new URL(storageUrl);
    cdnUrl = new URL(options.cdnBaseUrl);
  } catch {
    return null;
  }

  let rawPath: string | null = null;

  // 1. Match configured CDN_BASE_URL (handles both custom CDN domains and
  //    https://storage.googleapis.com/<bucket> base URLs)
  if (url.origin === cdnUrl.origin) {
    const cdnPrefix = cdnUrl.pathname.replace(/\/+$/, "");
    if (cdnPrefix === "") {
      rawPath = url.pathname.replace(/^\/+/, "");
    } else if (url.pathname.startsWith(`${cdnPrefix}/`)) {
      rawPath = url.pathname.slice(cdnPrefix.length + 1);
    }
  }

  // 2. Fallback: path-style GCS URL even if CDN_BASE_URL later changes to a custom domain
  if (
    rawPath === null &&
    (url.hostname === "storage.googleapis.com" ||
      url.hostname === "storage.cloud.google.com")
  ) {
    const bucketPrefix = `/${options.bucketName}/`;
    if (url.pathname.startsWith(bucketPrefix)) {
      rawPath = url.pathname.slice(bucketPrefix.length);
    }
  }

  // 3. Fallback: virtual-hosted GCS URL (https://<bucket>.storage.googleapis.com/<object>)
  if (
    rawPath === null &&
    url.hostname === `${options.bucketName}.storage.googleapis.com`
  ) {
    rawPath = url.pathname.replace(/^\/+/, "");
  }

  if (!rawPath) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath).replace(/^\/+/, "");
  } catch {
    return null;
  }

  if (!decoded || decoded.split("/").some((segment) => segment === "..")) {
    return null;
  }

  return decoded;
}
