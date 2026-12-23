import type { AdPlacement } from "~/types/domain";

export interface AdSenseConfig {
  clientId: string | null;
  slotId: string | null;
  testMode: boolean;
}

function readConfigValue(key: keyof NonNullable<Window["__APP_CONFIG__"]>): string | null {
  const runtimeVal =
    typeof window === "undefined" ? undefined : window.__APP_CONFIG__?.[key]?.trim();
  const buildVal = (import.meta.env as Record<string, string | undefined>)[key]?.trim();
  const resolved = runtimeVal || buildVal || "";
  return resolved.length > 0 ? resolved : null;
}

const PLACEMENT_SLOT_KEY: Record<
  AdPlacement,
  keyof NonNullable<Window["__APP_CONFIG__"]>
> = {
  HOME_HERO: "VITE_ADSENSE_SLOT_HOME_HERO",
  SEARCH_TOP: "VITE_ADSENSE_SLOT_SEARCH_TOP",
  LISTING_SIDEBAR: "VITE_ADSENSE_SLOT_LISTING_SIDEBAR",
};

export function getAdSenseConfig(placement: AdPlacement): AdSenseConfig {
  const rawClient = readConfigValue("VITE_ADSENSE_CLIENT_ID");
  const clientId = rawClient && /^ca-pub-\d{8,}$/i.test(rawClient) ? rawClient : null;
  const slotId = readConfigValue(PLACEMENT_SLOT_KEY[placement]);
  const testFlag = readConfigValue("VITE_ADSENSE_TEST_MODE");
  const testMode = testFlag === "true" || testFlag === "1";

  return {
    clientId,
    slotId,
    testMode,
  };
}

let adSenseScriptInjectedFor: string | null = null;

export function ensureAdSenseScriptLoaded(clientId: string): void {
  if (typeof document === "undefined") return;
  if (adSenseScriptInjectedFor === clientId) return;

  const existing = document.querySelector<HTMLScriptElement>(
    'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'
  );
  if (existing) {
    adSenseScriptInjectedFor = clientId;
    return;
  }

  const script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
    clientId
  )}`;
  document.head.appendChild(script);
  adSenseScriptInjectedFor = clientId;
}
