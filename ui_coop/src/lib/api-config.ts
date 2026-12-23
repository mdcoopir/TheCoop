export function getApiBaseUrl(): string {
  const runtimeUrl =
    typeof window === "undefined"
      ? undefined
      : window.__APP_CONFIG__?.VITE_API_URL?.trim();
  const baseUrl = runtimeUrl || import.meta.env.VITE_API_URL?.trim();

  if (!baseUrl) {
    throw new Error("VITE_API_URL is not configured.");
  }

  return baseUrl.replace(/\/+$/, "");
}
