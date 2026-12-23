import { env } from "../../config/env.js";
import type { ExternalListingProvider } from "../search-federation.js";
import { ExpediaRapidVrboProvider, VrboMockProvider } from "./vrbo.provider.js";
import { AirbnbMockProvider, AirbnbPartnerProvider } from "./airbnb.provider.js";

/**
 * Resolves simulated mock latency for progressive-search testing.
 * Hard-disabled (always 0ms) outside local/test environments (never runs in production)
 * and during automated unit tests (NODE_ENV=test).
 */
export function resolveMockProviderDelayMs(
  configuredDelayMs: number,
  appEnv = env.APP_ENV,
  nodeEnv = env.NODE_ENV
): number {
  if (appEnv !== "local" && appEnv !== "test") return 0;
  if (nodeEnv === "test") return 0;
  return Math.max(0, configuredDelayMs);
}

/**
 * Returns all configured external search providers in priority order:
 * 1. VRBO (priority 2 after VMP)
 * 2. AIRBNB (priority 3 after VRBO)
 */
export function getConfiguredExternalProviders(): ExternalListingProvider[] {
  const providers: ExternalListingProvider[] = [];

  if (env.VRBO_PROVIDER_MODE === "mock") {
    providers.push(
      new VrboMockProvider(resolveMockProviderDelayMs(env.MOCK_VRBO_DELAY_MS))
    );
  } else if (env.VRBO_PROVIDER_MODE === "rapid") {
    if (env.EXPEDIA_RAPID_API_KEY && env.EXPEDIA_RAPID_SHARED_SECRET) {
      providers.push(
        new ExpediaRapidVrboProvider({
          baseUrl: env.EXPEDIA_RAPID_BASE_URL,
          apiKey: env.EXPEDIA_RAPID_API_KEY,
          sharedSecret: env.EXPEDIA_RAPID_SHARED_SECRET,
          affiliateBaseUrl: env.VRBO_AFFILIATE_BASE_URL,
        })
      );
    } else {
      console.warn(
        "VRBO_PROVIDER_MODE=rapid is set, but EXPEDIA_RAPID_API_KEY / EXPEDIA_RAPID_SHARED_SECRET are missing."
      );
    }
  }

  if (env.AIRBNB_PROVIDER_MODE === "mock") {
    providers.push(
      new AirbnbMockProvider(resolveMockProviderDelayMs(env.MOCK_AIRBNB_DELAY_MS))
    );
  } else if (env.AIRBNB_PROVIDER_MODE === "partner") {
    if (env.AIRBNB_PARTNER_BASE_URL && env.AIRBNB_PARTNER_API_KEY) {
      providers.push(
        new AirbnbPartnerProvider({
          baseUrl: env.AIRBNB_PARTNER_BASE_URL,
          apiKey: env.AIRBNB_PARTNER_API_KEY,
          affiliateBaseUrl: env.AIRBNB_AFFILIATE_BASE_URL,
        })
      );
    } else {
      console.warn(
        "AIRBNB_PROVIDER_MODE=partner is set, but AIRBNB_PARTNER_BASE_URL / AIRBNB_PARTNER_API_KEY are missing."
      );
    }
  }

  return providers;
}
