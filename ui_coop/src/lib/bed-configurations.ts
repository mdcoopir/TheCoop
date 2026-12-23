export type BedType =
  | "KING"
  | "CALIFORNIA_KING"
  | "QUEEN"
  | "FULL_DOUBLE"
  | "TWIN"
  | "TWIN_XL"
  | "BUNK_TWIN_OVER_TWIN"
  | "BUNK_TWIN_OVER_FULL"
  | "BUNK_FULL_OVER_FULL"
  | "TRUNDLE"
  | "SOFA_BED"
  | "FUTON"
  | "MURPHY_BED"
  | "DAYBED"
  | "COUCH"
  | "AIR_MATTRESS"
  | "ROLLAWAY_BED"
  | "CRIB";

export interface BedTypeOption {
  type: BedType;
  label: string;
  defaultSleepCapacity: number;
  category: "Standard Beds" | "Bunk & Multi-Sleeper" | "Living Area & Extra";
}

export interface BedConfigurationItem {
  id: string;
  bedType: BedType;
  quantity: number;
  sleepCapacity: number;
  roomLabel?: string | null;
}

export const BED_TYPE_OPTIONS: BedTypeOption[] = [
  { type: "KING", label: "King Bed", defaultSleepCapacity: 2, category: "Standard Beds" },
  {
    type: "CALIFORNIA_KING",
    label: "California King Bed",
    defaultSleepCapacity: 2,
    category: "Standard Beds",
  },
  { type: "QUEEN", label: "Queen Bed", defaultSleepCapacity: 2, category: "Standard Beds" },
  {
    type: "FULL_DOUBLE",
    label: "Full / Double Bed",
    defaultSleepCapacity: 2,
    category: "Standard Beds",
  },
  {
    type: "TWIN",
    label: "Twin / Single Bed",
    defaultSleepCapacity: 1,
    category: "Standard Beds",
  },
  { type: "TWIN_XL", label: "Twin XL Bed", defaultSleepCapacity: 1, category: "Standard Beds" },
  {
    type: "BUNK_TWIN_OVER_TWIN",
    label: "Bunk Bed (Twin over Twin)",
    defaultSleepCapacity: 2,
    category: "Bunk & Multi-Sleeper",
  },
  {
    type: "BUNK_TWIN_OVER_FULL",
    label: "Bunk Bed (Twin over Full)",
    defaultSleepCapacity: 3,
    category: "Bunk & Multi-Sleeper",
  },
  {
    type: "BUNK_FULL_OVER_FULL",
    label: "Bunk Bed (Full over Full)",
    defaultSleepCapacity: 4,
    category: "Bunk & Multi-Sleeper",
  },
  {
    type: "TRUNDLE",
    label: "Trundle Bed",
    defaultSleepCapacity: 2,
    category: "Bunk & Multi-Sleeper",
  },
  {
    type: "SOFA_BED",
    label: "Sofa Bed / Pull-Out Couch",
    defaultSleepCapacity: 2,
    category: "Living Area & Extra",
  },
  { type: "FUTON", label: "Futon", defaultSleepCapacity: 2, category: "Living Area & Extra" },
  {
    type: "MURPHY_BED",
    label: "Murphy Bed",
    defaultSleepCapacity: 2,
    category: "Living Area & Extra",
  },
  { type: "DAYBED", label: "Daybed", defaultSleepCapacity: 1, category: "Living Area & Extra" },
  {
    type: "COUCH",
    label: "Couch / Sectional",
    defaultSleepCapacity: 1,
    category: "Living Area & Extra",
  },
  {
    type: "AIR_MATTRESS",
    label: "Air / Floor Mattress",
    defaultSleepCapacity: 1,
    category: "Living Area & Extra",
  },
  {
    type: "ROLLAWAY_BED",
    label: "Rollaway / Folding Bed",
    defaultSleepCapacity: 1,
    category: "Living Area & Extra",
  },
  {
    type: "CRIB",
    label: "Crib / Pack 'n Play",
    defaultSleepCapacity: 1,
    category: "Living Area & Extra",
  },
];

const BED_OPTION_MAP = new Map<string, BedTypeOption>(
  BED_TYPE_OPTIONS.map((opt) => [opt.type, opt])
);

export function getBedTypeOption(type: string): BedTypeOption {
  return BED_OPTION_MAP.get(type) ?? BED_TYPE_OPTIONS[2]!;
}

export function getBedTypeLabel(type: string): string {
  return getBedTypeOption(type).label;
}

export function makeBedId(): string {
  return `bed-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createBedItem(
  bedType: BedType = "QUEEN",
  roomLabel = "",
  quantity = 1,
  sleepCapacity?: number
): BedConfigurationItem {
  const opt = getBedTypeOption(bedType);
  return {
    id: makeBedId(),
    bedType,
    quantity: Math.max(1, Math.min(20, Math.round(quantity))),
    sleepCapacity: Math.max(1, Math.min(6, Math.round(sleepCapacity ?? opt.defaultSleepCapacity))),
    roomLabel: roomLabel.trim() || null,
  };
}

export function summarizeBedConfigurations(items: BedConfigurationItem[]): {
  totalBeds: number;
  maxGuests: number;
} {
  let totalBeds = 0;
  let maxGuests = 0;
  for (const item of items) {
    const qty = Math.max(1, Math.min(20, Math.round(item.quantity || 1)));
    const cap = Math.max(1, Math.min(6, Math.round(item.sleepCapacity || 1)));
    totalBeds += qty;
    maxGuests += qty * cap;
  }
  return { totalBeds, maxGuests };
}

/**
 * Generates sensible starter bed rows for existing listings that don't yet have
 * granular bedConfigurations saved, matching their existing bed count & guest capacity.
 */
export function buildStarterBedConfigurations(
  bedrooms: number,
  beds: number,
  maxGuests: number
): BedConfigurationItem[] {
  const targetBeds = Math.max(1, Math.min(20, Math.round(beds || 1)));
  const targetGuests = Math.max(1, Math.min(60, Math.round(maxGuests || 2)));

  if (targetBeds === 1) {
    const type: BedType = targetGuests >= 2 ? "QUEEN" : "TWIN";
    return [createBedItem(type, bedrooms > 0 ? "Primary Bedroom" : "Sleeping Area", 1, Math.min(6, targetGuests))];
  }

  const items: BedConfigurationItem[] = [];
  let remainingGuests = targetGuests;
  for (let i = 0; i < targetBeds; i++) {
    const remainingBeds = targetBeds - i;
    const desiredCap =
      remainingBeds === 1
        ? Math.max(1, Math.min(4, remainingGuests))
        : remainingGuests - (remainingBeds - 1) >= 2
          ? 2
          : 1;
    const bedType: BedType =
      i === 0 && desiredCap >= 2
        ? "KING"
        : desiredCap >= 3
          ? "BUNK_TWIN_OVER_FULL"
          : desiredCap === 2
            ? "QUEEN"
            : "TWIN";
    const roomLabel =
      bedrooms > 0
        ? i === 0
          ? "Primary Bedroom"
          : i < bedrooms
            ? `Bedroom ${i + 1}`
            : "Living Area"
        : "Sleeping Area";
    items.push(createBedItem(bedType, roomLabel, 1, desiredCap));
    remainingGuests = Math.max(0, remainingGuests - desiredCap);
  }
  return items;
}
