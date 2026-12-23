import { Storage } from "@google-cloud/storage";
import { env } from "../config/env.js";
import {
  buildPublicCdnUrlFromBase,
  extensionFromContentType,
  extractGcsObjectPath,
} from "./storage-url.js";

const storage = new Storage({ projectId: env.GCP_PROJECT_ID });
export const mediaBucket = storage.bucket(env.GCS_MEDIA_BUCKET);

export { extensionFromContentType };

export function buildPublicCdnUrl(objectPath: string): string {
  return buildPublicCdnUrlFromBase(env.CDN_BASE_URL, objectPath);
}

export function extractObjectPathFromUrl(storageUrl: string): string | null {
  return extractGcsObjectPath(storageUrl, {
    cdnBaseUrl: env.CDN_BASE_URL,
    bucketName: env.GCS_MEDIA_BUCKET,
  });
}