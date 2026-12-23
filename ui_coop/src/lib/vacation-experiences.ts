import { getApiBaseUrl } from "~/lib/api-config";

export const MAX_VACATION_EXPERIENCES = 7;

export type ExperienceCategory =
  | "Coastal & Water"
  | "Mountains & Outdoors"
  | "Culture & Entertainment"
  | "Relaxation & Lifestyle";

export interface PublicVacationExperience {
  slug: string;
  name: string;
  tagline: string;
  category: ExperienceCategory;
  imageUrl: string;
}

export interface SuggestedPropertyExperience {
  slug: string;
  name: string;
  category: ExperienceCategory;
  reason: string;
  score: number;
}

export interface RecommendedUserExperiences {
  slugs: string[];
  experiences: PublicVacationExperience[];
  source: "AGE_AND_LOCATION" | "AGE_ONLY" | "LOCATION_ONLY" | "NATIONAL_DEFAULT";
  summary: string;
  ageBracket: string | null;
  homeRegion: string | null;
}

export interface EffectiveUserExperiences {
  slugs: string[];
  experiences: PublicVacationExperience[];
  isCustomized: boolean;
  summary: string;
}

let cachedCatalogPromise: Promise<PublicVacationExperience[]> | null = null;

export async function loadVacationExperiencesCatalog(): Promise<PublicVacationExperience[]> {
  if (!cachedCatalogPromise) {
    cachedCatalogPromise = fetch(`${getApiBaseUrl()}/api/experiences`)
      .then(async (res) => {
        if (!res.ok) throw new Error("Unable to load vacation experiences catalog.");
        const data = (await res.json()) as { experiences?: PublicVacationExperience[] };
        return data.experiences ?? [];
      })
      .catch((err) => {
        cachedCatalogPromise = null;
        throw err;
      });
  }
  return cachedCatalogPromise;
}

export async function fetchPropertyExperienceSuggestions(
  params: {
    city?: string;
    state?: string;
    propertyType?: string;
    amenities?: string[];
  },
  signal?: AbortSignal
): Promise<SuggestedPropertyExperience[]> {
  const qs = new URLSearchParams();
  if (params.city?.trim()) qs.set("city", params.city.trim());
  if (params.state?.trim()) qs.set("state", params.state.trim());
  if (params.propertyType?.trim()) qs.set("propertyType", params.propertyType.trim());
  if (params.amenities && params.amenities.length > 0) {
    qs.set("amenities", params.amenities.join(","));
  }
  const res = await fetch(`${getApiBaseUrl()}/api/experiences/suggest?${qs.toString()}`, {
    signal,
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { suggestions?: SuggestedPropertyExperience[] };
  return data.suggestions ?? [];
}

export async function fetchUserExperienceRecommendations(
  params: {
    age?: number | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
  },
  signal?: AbortSignal
): Promise<RecommendedUserExperiences> {
  const qs = new URLSearchParams();
  if (typeof params.age === "number" && Number.isFinite(params.age) && params.age >= 18) {
    qs.set("age", String(Math.round(params.age)));
  }
  if (params.city?.trim()) qs.set("city", params.city.trim());
  if (params.state?.trim()) qs.set("state", params.state.trim());
  if (params.postalCode?.trim()) qs.set("postalCode", params.postalCode.trim());

  const res = await fetch(
    `${getApiBaseUrl()}/api/experiences/recommendations?${qs.toString()}`,
    { signal }
  );
  if (!res.ok) {
    throw new Error("Unable to load recommended vacation experiences.");
  }
  return (await res.json()) as RecommendedUserExperiences;
}
