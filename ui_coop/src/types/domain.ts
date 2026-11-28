export type AdPlacement = "HOME_HERO" | "SEARCH_TOP" | "LISTING_SIDEBAR";

export interface AdCampaign {
  id: string;
  placement: AdPlacement;
  title: string;
  imageUrl: string;
  targetUrl: string;
}
