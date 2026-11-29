import { Storage } from "@google-cloud/storage";
import { env } from "../config/env.js";

const storage = new Storage({ projectId: env.GCP_PROJECT_ID });
export const mediaBucket = storage.bucket(env.GCS_MEDIA_BUCKET);

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export function extensionFromContentType(contentType: string): string {
  return EXTENSION_BY_MIME[contentType] ?? "bin";
}

export function buildPublicCdnUrl(objectPath: string): string {
  const base = env.CDN_BASE_URL.replace(/\/+$/, "");
  return `${base}/${objectPath}`;
}