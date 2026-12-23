import { getApiBaseUrl } from "~/lib/api-config";

export interface ResolvedPropertyAddress {
  city: string;
  stateProvince: string;
  postalCode: string;
  countryCode: string;
  lat: number;
  lng: number;
  formattedAddress: string;
  precision: "exact" | "postal_code";
}

export interface AddressSuggestion {
  addressLine1: string;
  city: string;
  stateProvince: string;
  postalCode: string;
  countryCode: string;
  lat: number;
  lng: number;
  formattedAddress: string;
  magicKey?: string;
}

export function isLookupReadyPostalCode(postalCode: string, countryCode: string): boolean {
  const zip = postalCode.trim();
  const cc = countryCode.trim().toUpperCase() || "US";
  if (cc === "US") {
    return /^\d{5}(?:-\d{4})?$/.test(zip);
  }
  return zip.length >= 4 && zip.length <= 12;
}

export async function lookupPropertyAddress(params: {
  addressLine1: string;
  postalCode: string;
  countryCode: string;
  token: string;
  magicKey?: string;
  signal?: AbortSignal;
}): Promise<ResolvedPropertyAddress | null> {
  const query = new URLSearchParams({
    postalCode: params.postalCode.trim(),
    countryCode: params.countryCode.trim().toUpperCase() || "US",
  });
  const street = params.addressLine1.trim();
  if (street) {
    query.set("addressLine1", street);
  }
  if (params.magicKey?.trim()) {
    query.set("magicKey", params.magicKey.trim());
  }

  const res = await fetch(`${getApiBaseUrl()}/api/properties/lookup-address?${query.toString()}`, {
    headers: {
      Authorization: `Bearer ${params.token}`,
    },
    ...(params.signal ? { signal: params.signal } : {}),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as { resolved?: ResolvedPropertyAddress };
  return data.resolved ?? null;
}

export async function suggestPropertyAddresses(params: {
  query: string;
  postalCode?: string;
  city?: string;
  stateProvince?: string;
  countryCode?: string;
  token: string;
  signal?: AbortSignal;
}): Promise<AddressSuggestion[]> {
  const q = params.query.trim();
  if (q.length < 3) return [];

  const search = new URLSearchParams({
    q,
    countryCode: (params.countryCode ?? "US").trim().toUpperCase() || "US",
  });
  if (params.postalCode?.trim()) search.set("postalCode", params.postalCode.trim());
  if (params.city?.trim()) search.set("city", params.city.trim());
  if (params.stateProvince?.trim()) search.set("stateProvince", params.stateProvince.trim());

  const res = await fetch(
    `${getApiBaseUrl()}/api/properties/suggest-addresses?${search.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${params.token}`,
      },
      ...(params.signal ? { signal: params.signal } : {}),
    }
  );

  if (!res.ok) return [];
  const data = (await res.json()) as { suggestions?: AddressSuggestion[] };
  return Array.isArray(data.suggestions) ? data.suggestions : [];
}
