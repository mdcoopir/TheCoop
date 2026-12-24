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

const UNIT_TOKEN_SOURCE =
  "(?:(?:(?:bldg|building)\\.?[\\s#]*[a-z0-9-]+(?:,\\s*|\\s+))?(?:apt|apartment|unit|suite|ste|bldg|building|floor|fl|room|rm|lot|space|spc|condo|cabin|villa|ph)\\.?[\\s#]*[a-z0-9-]+|#[ \\t]*[a-z0-9-]+)";

const TRAILING_UNIT_REGEX = new RegExp(`^(.*?)(?:,\\s*|\\s+)(${UNIT_TOKEN_SOURCE})$`, "i");
const STANDALONE_UNIT_REGEX = new RegExp(`^(${UNIT_TOKEN_SOURCE})$`, "i");
const INLINE_UNIT_REGEX = new RegExp(`(?:^|\\s)(${UNIT_TOKEN_SOURCE})(?=$|\\s|,)`, "i");

/**
 * Separates a secondary unit designator (e.g. "#13", "Apt 4B", "Unit 201",
 * "Bldg B, Suite 4") from either a street-only line ("257 Clubhouse Dr #13")
 * or a full pasted address ("257 Clubhouse Dr #13, Branson, MO 65616") so
 * autocomplete moves the unit into Address Line 2 instead of erasing it.
 */
export function splitStreetAndUnit(rawInput: string): {
  street: string;
  unit: string | null;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { street: "", unit: null };

  // 1. Inspect comma-separated segments first (e.g. "257 Clubhouse Dr #13, Branson, MO 65616"
  //    or "257 Clubhouse Dr, Unit 13, Branson, MO 65616" or "500 Resort Way, Bldg 2, Suite 200, Sedona, AZ")
  const segments = trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length > 0) {
    const firstSeg = segments[0]!;
    const firstMatch = TRAILING_UNIT_REGEX.exec(firstSeg);
    if (firstMatch?.[1] && firstMatch[2]) {
      const street = firstMatch[1].trim().replace(/,+$/, "").trim();
      const unit = firstMatch[2].trim();
      if (street.length >= 3) {
        return { street, unit };
      }
    }

    // Check if the 2nd (and optional 3rd) comma segments are standalone unit designators
    if (segments.length >= 2 && STANDALONE_UNIT_REGEX.test(segments[1]!)) {
      const unitParts = [segments[1]!];
      if (segments.length >= 3 && STANDALONE_UNIT_REGEX.test(segments[2]!)) {
        unitParts.push(segments[2]!);
      }
      if (firstSeg.length >= 3) {
        return { street: firstSeg, unit: unitParts.join(", ") };
      }
    }
  }

  // 2. Handle no-comma full addresses like "257 Clubhouse Dr #13 Branson MO 65616"
  const inlineMatch = INLINE_UNIT_REGEX.exec(trimmed);
  if (inlineMatch?.[1] && typeof inlineMatch.index === "number") {
    const before = trimmed.slice(0, inlineMatch.index).trim().replace(/,+$/, "").trim();
    const unit = inlineMatch[1].trim();
    if (before.length >= 3) {
      return { street: before, unit };
    }
  }

  return { street: segments[0] ?? trimmed, unit: null };
}

export function formatFullStreetAddress(
  addressLine1: string,
  addressLine2?: string | null
): string {
  const line1 = addressLine1.trim();
  const line2 = addressLine2?.trim() ?? "";
  if (!line1) return line2;
  if (!line2) return line1;
  return line2.startsWith("#") ? `${line1} ${line2}` : `${line1}, ${line2}`;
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
