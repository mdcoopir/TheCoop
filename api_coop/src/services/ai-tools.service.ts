import { Type, type FunctionDeclaration } from "@google/genai";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  properties,
  propertyCalendarBlocks,
  bookings,
  adCampaigns,
  users,
} from "../db/schema.js";
import { searchKnowledgeBase } from "../lib/vertex.js";

type DbUser = typeof users.$inferSelect;

// Tools that mutate data or trigger financial/calendar changes pause for UI approval
export const CONFIRMATION_REQUIRED_TOOLS = new Set(["block_property_dates"]);

const searchHelpDocsDecl: FunctionDeclaration = {
  name: "search_help_docs",
  description:
    "Search official platform guides, FAQs, verification instructions, and cancellation policies.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: { type: Type.STRING, description: "The topic or question to look up." },
    },
    required: ["query"],
  },
};

const searchPropertiesDecl: FunctionDeclaration = {
  name: "search_properties",
  description: "Search active short-term rental listings by city, guest count, and max nightly rate.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      city: { type: Type.STRING, description: "City name, e.g., 'Sedona'" },
      guests: { type: Type.INTEGER, description: "Minimum guest capacity required" },
      maxNightlyRateDollars: { type: Type.NUMBER, description: "Maximum nightly rate in USD" },
    },
    required: ["city"],
  },
};

const blockPropertyDatesDecl: FunctionDeclaration = {
  name: "block_property_dates",
  description:
    "Block off dates on a landlord's property calendar for personal use or maintenance.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      propertyId: { type: Type.STRING, description: "UUID of the landlord's property" },
      startDate: { type: Type.STRING, description: "Inclusive start date (YYYY-MM-DD)" },
      endDate: { type: Type.STRING, description: "Exclusive checkout/end date (YYYY-MM-DD)" },
      reason: {
        type: Type.STRING,
        enum: ["OWNER_BLOCK", "MAINTENANCE"],
        description: "Reason for blocking dates",
      },
      notes: { type: Type.STRING, description: "Optional note for the block" },
    },
    required: ["propertyId", "startDate", "endDate", "reason"],
  },
};

const getLandlordOverviewDecl: FunctionDeclaration = {
  name: "get_landlord_overview",
  description: "List the current landlord's properties and active ad campaign performance.",
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

/**
 * Returns only the tools permitted for the logged-in user's role
 */
export function getToolsForUser(user: DbUser): FunctionDeclaration[] {
  const baseTools = [searchHelpDocsDecl, searchPropertiesDecl];

  if (user.role === "LANDLORD" || user.role === "BOTH" || user.role === "ADMIN") {
    return [...baseTools, getLandlordOverviewDecl, blockPropertyDatesDecl];
  }

  return baseTools;
}

/**
 * Generates a human-readable summary for the SolidStart confirmation card
 */
export function formatConfirmationSummary(toolName: string, args: Record<string, any>): string {
  if (toolName === "block_property_dates") {
    return `Block property ${args.propertyId} from ${args.startDate} to ${args.endDate} (${args.reason})?`;
  }
  return `Confirm executing ${toolName}?`;
}

/**
 * Executes a tool strictly scoped to the authenticated user's ID and ownership
 */
export async function executeAiTool(
  toolName: string,
  args: Record<string, any>,
  user: DbUser
): Promise<Record<string, any>> {
  switch (toolName) {
    case "search_help_docs": {
      const docs = await searchKnowledgeBase(args.query);
      return { articles: docs };
    }

    case "search_properties": {
      const maxCents = args.maxNightlyRateDollars
        ? Math.round(args.maxNightlyRateDollars * 100)
        : 10_000_000;

      const results = await db
        .select({
          id: properties.id,
          title: properties.title,
          city: properties.city,
          maxGuests: properties.maxGuests,
          nightlyRateDollars: sql<number>`${properties.baseNightlyRateCents} / 100.0`,
        })
        .from(properties)
        .where(
          and(
            eq(properties.status, "ACTIVE"),
            sql`LOWER(${properties.city}) = LOWER(${args.city})`,
            args.guests ? sql`${properties.maxGuests} >= ${args.guests}` : undefined,
            sql`${properties.baseNightlyRateCents} <= ${maxCents}`
          )
        )
        .limit(5);

      return { listings: results };
    }

    case "get_landlord_overview": {
      const myProperties = await db
        .select({ id: properties.id, title: properties.title, status: properties.status })
        .from(properties)
        .where(eq(properties.landlordId, user.id));

      const myAds = await db
        .select({
          id: adCampaigns.id,
          title: adCampaigns.title,
          placement: adCampaigns.placement,
          status: adCampaigns.status,
          impressions: adCampaigns.impressionsCount,
          clicks: adCampaigns.clicksCount,
        })
        .from(adCampaigns)
        .where(eq(adCampaigns.advertiserUserId, user.id));

      return { properties: myProperties, adCampaigns: myAds };
    }

    case "block_property_dates": {
      // Ownership check: verify the property belongs to this landlord
      const [owned] = await db
        .select({ id: properties.id, title: properties.title })
        .from(properties)
        .where(and(eq(properties.id, args.propertyId), eq(properties.landlordId, user.id)))
        .limit(1);

      if (!owned) {
        return { error: "Unauthorized: You do not own this property." };
      }

      const halfOpenRange = `[${args.startDate},${args.endDate})`;
      await db.insert(propertyCalendarBlocks).values({
        propertyId: owned.id,
        blockedDates: halfOpenRange,
        reason: args.reason,
        notes: args.notes ?? "Blocked via Coop AI Assistant",
      });

      return {
        success: true,
        propertyTitle: owned.title,
        blockedRange: halfOpenRange,
      };
    }

    default:
      return { error: `Unknown tool: ${toolName}` };
  }
}