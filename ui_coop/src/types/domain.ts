export type AdPlacement = "HOME_HERO" | "SEARCH_TOP" | "LISTING_SIDEBAR";
export type AdSourceType = "USER_PAID" | "INTERNAL_PROMO";

export interface AdCampaign {
  id: string;
  placement: AdPlacement;
  sourceType?: AdSourceType;
  title: string;
  imageUrl: string;
  targetUrl: string;
}
