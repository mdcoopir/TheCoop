/// <reference types="vite/client" />

interface Window {
  __APP_CONFIG__?: {
    VITE_API_URL?: string;
    VITE_ADSENSE_CLIENT_ID?: string;
    VITE_ADSENSE_SLOT_HOME_HERO?: string;
    VITE_ADSENSE_SLOT_SEARCH_TOP?: string;
    VITE_ADSENSE_SLOT_LISTING_SIDEBAR?: string;
    VITE_ADSENSE_TEST_MODE?: string;
  };
  adsbygoogle?: Array<Record<string, unknown>>;
}
