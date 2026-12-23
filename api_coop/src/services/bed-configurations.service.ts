import { z } from "zod";

export const BED_TYPE_VALUES = [
  "KING",
  "CALIFORNIA_KING",
  "QUEEN",
  "FULL_DOUBLE",
  "TWIN",
  "TWIN_XL",
  "BUNK_TWIN_OVER_TWIN",
  "BUNK_TWIN_OVER_FULL",
  "BUNK_FULL_OVER_FULL",
  "TRUNDLE",
  "SOFA_BED",
  "FUTON",
  "MURPHY_BED",
  "DAYBED",
  "COUCH",
  "AIR_MATTRESS",
  "ROLLAWAY_BED",
  "CRIB",
] as const;

export type BedType = (typeof BED_TYPE_VALUES)[number];

export interface BedTypeMeta {
  type: BedType;
  label: string;
  defaultSleepCapacity: number;
}

export const BED_TYPE_CATALOG: BedTypeMeta[] = [
  { type: "KING", label: "King Bed", defaultSleepCapacity: 2 },
  { type: "CALIFORNIA_KING", label: "California King Bed", defaultSleepCapacity: 2 },
  { type: "QUEEN", label: "Queen Bed", defaultSleepCapacity: 2 },
  { type: "FULL_DOUBLE", label: "Full / Double Bed", defaultSleepCapacity: 2 },
  { type: "TWIN", label: "Twin / Single Bed", defaultSleepCapacity: 1 },
  { type: "TWIN_XL", label: "Twin XL Bed", defaultSleepCapacity: 1 },
  { type: "BUNK_TWIN_OVER_TWIN", label: "Bunk Bed (Twin over Twin)", defaultSleepCapacity: 2 },
  { type: "BUNK_TWIN_OVER_FULL", label: "Bunk Bed (Twin over Full)", defaultSleepCapacity: 3 },
  { type: "BUNK_FULL_OVER_FULL", label: "Bunk Bed (Full over Full)", defaultSleepCapacity: 4 },
  { type: "TRUNDLE", label: "Trundle Bed", defaultSleepCapacity: 2 },
  { type: "SOFA_BED", label: "Sofa Bed / Pull-Out Couch", defaultSleepCapacity: 2 },
  { type: "FUTON", label: "Futon", defaultSleepCapacity: 2 },
  { type: "MURPHY_BED", label: "Murphy Bed", defaultSleepCapacity: 2 },
  { type: "DAYBED", label: "Daybed", defaultSleepCapacity: 1 },
  { type: "COUCH", label: "Couch / Sectional", defaultSleepCapacity: 1 },
  { type: "AIR_MATTRESS", label: "Air / Floor Mattress", defaultSleepCapacity: 1 },
  { type: "ROLLAWAY_BED", label: "Rollaway / Folding Bed", defaultSleepCapacity: 1 },
  { type: "CRIB", label: "Crib / Pack 'n Play", defaultSleepCapacity: 1 },
];

export const bedConfigurationItemSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  bedType: z.enum(BED_TYPE_VALUES),
  quantity: z.number().int().min(1).max(20).default(1),
  sleepCapacity: z.number().int().min(1).max(6),
  roomLabel: z.string().trim().max(80).nullable().optional(),
});

export type PropertyBedConfiguration = {
  id?: string | undefined;
  bedType: BedType;
  quantity: number;
  sleepCapacity: number;
  roomLabel?: string | null | undefined;
};

export function summarizeBedConfigurations(
  items: PropertyBedConfiguration[] | null | undefined
): { totalBeds: number; maxGuests: number } | null {
  if (!Array.isArray(items) || items.length === 0) return null;

  let totalBeds = 0;
  let maxGuests = 0;
  for (const item of items) {
    const qty = Math.max(1, Math.min(20, Math.round(item.quantity || 1)));
    const cap = Math.max(1, Math.min(6, Math.round(item.sleepCapacity || 1)));
    totalBeds += qty;
    maxGuests += qty * cap;
  }

  return {
    totalBeds: Math.min(100, totalBeds),
    maxGuests: Math.max(1, Math.min(60, maxGuests)),
  };
}
