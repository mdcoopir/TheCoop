export const IMPERSONATE_HEADER = "X-Impersonate-User-Id";
export const IMPERSONATE_STORAGE_KEY = "coop.admin.impersonateUserId";

export function getStoredImpersonationUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.sessionStorage.getItem(IMPERSONATE_STORAGE_KEY)?.trim();
    return val || null;
  } catch {
    return null;
  }
}

export function setStoredImpersonationUserId(userId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (userId && userId.trim()) {
      window.sessionStorage.setItem(IMPERSONATE_STORAGE_KEY, userId.trim());
    } else {
      window.sessionStorage.removeItem(IMPERSONATE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

/**
 * Installs a lightweight window.fetch wrapper that automatically attaches
 * `X-Impersonate-User-Id` to non-admin API requests while an admin is
 * impersonating a user in the Test environment.
 *
 * Returns a cleanup function that restores the original fetch.
 */
export function installImpersonationFetchInterceptor(
  getApiBaseUrl: () => string,
  getTargetUserId: () => string | null
): () => void {
  if (typeof window === "undefined" || typeof window.fetch !== "function") {
    return () => {};
  }

  const originalFetch = window.fetch.bind(window);

  const wrappedFetch: typeof window.fetch = (input, init) => {
    const targetId = getTargetUserId();
    if (!targetId) {
      return originalFetch(input, init);
    }

    const url = resolveRequestUrl(input);
    const apiBase = getApiBaseUrl().replace(/\/+$/, "");
    const isApiRequest =
      (apiBase && url.startsWith(`${apiBase}/api/`)) ||
      url.startsWith("/api/");

    if (!isApiRequest) {
      return originalFetch(input, init);
    }

    // Never attach impersonation header to /api/admin/* or /api/impersonation/* endpoints
    const isActorOnlyEndpoint =
      (apiBase &&
        (url.startsWith(`${apiBase}/api/admin`) ||
          url.startsWith(`${apiBase}/api/impersonation`))) ||
      url.startsWith("/api/admin") ||
      url.startsWith("/api/impersonation");
    if (isActorOnlyEndpoint) {
      return originalFetch(input, init);
    }

    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    if (!headers.has(IMPERSONATE_HEADER)) {
      headers.set(IMPERSONATE_HEADER, targetId);
    }

    return originalFetch(input, { ...init, headers });
  };

  window.fetch = wrappedFetch;

  return () => {
    if (window.fetch === wrappedFetch) {
      window.fetch = originalFetch;
    }
  };
}
