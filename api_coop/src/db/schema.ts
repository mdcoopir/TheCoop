import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  date,
  smallint,
  integer,
  bigint,
  numeric,
  boolean,
  jsonb,
  customType,
} from "drizzle-orm/pg-core";
import type {
  AiPricingProfile,
  HostDefaultAiPricingProfile,
} from "../services/ai-pricing-profile.js";
import type { CommunicationPreferenceChannel } from "../services/communication-preferences.js";

// Custom PostgreSQL column types for Cloud SQL extensions
const daterange = customType<{ data: string }>({
  dataType() {
    return "daterange";
  },
});

const tstzrange = customType<{ data: string }>({
  dataType() {
    return "tstzrange";
  },
});

const geographyPoint = customType<{ data: string }>({
  dataType() {
    return "geography(Point, 4326)";
  },
});

const vector768 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector(768)";
  },
  toDriver(value: number[]): string {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: string): number[] {
    return value.slice(1, -1).split(",").map(Number);
  },
});

// Enums
export const userRoleEnum = pgEnum("user_role", ["GUEST", "HOST", "BOTH", "ADMIN"]);
export const subscriptionTierEnum = pgEnum("subscription_tier", ["FREE", "PREMIUM"]);
export const propertyStatusEnum = pgEnum("property_status", ["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]);
export const cancellationPolicyEnum = pgEnum("cancellation_policy", ["FLEXIBLE", "MODERATE", "STRICT"]);
export const bookingStatusEnum = pgEnum("booking_status", ["PENDING_PAYMENT", "CONFIRMED", "CANCELLED", "COMPLETED"]);
export const bookingPayoutStatusEnum = pgEnum("booking_payout_status", [
  "HELD",
  "PROCESSING",
  "PAID",
  "FAILED",
  "REFUNDED",
]);
export type CancellationPolicyTier = (typeof cancellationPolicyEnum.enumValues)[number];
export interface CancellationPolicyTerms {
  fullRefundHoursBeforeCheckIn: number;
  partialRefundMinimumHoursBeforeCheckIn: number;
  partialAccommodationRefundPercent: number;
  partialCleaningRefundPercent: number;
  serviceFeeRefundOnFull: boolean;
  bookingGracePeriodHours: number;
  bookingGraceMinimumHoursBeforeCheckIn: number;
}
export const calendarBlockReasonEnum = pgEnum("calendar_block_reason", ["BOOKED", "OWNER_BLOCK", "MAINTENANCE"]);
export const adSourceTypeEnum = pgEnum("ad_source_type", ["USER_PAID", "INTERNAL_PROMO"]);
export const adPlacementEnum = pgEnum("ad_placement", ["HOME_HERO", "SEARCH_TOP", "LISTING_SIDEBAR"]);
export const adStatusEnum = pgEnum("ad_status", [
  "PENDING_PAYMENT",
  "PENDING_REVIEW",
  "ACTIVE",
  "PAUSED",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
]);
export const aiMessageRoleEnum = pgEnum("ai_message_role", ["USER", "ASSISTANT", "TOOL"]);

// Tables
export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  authUid: varchar("auth_uid", { length: 128 }).notNull().unique(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  phoneNumber: varchar("phone_number", { length: 20 }).notNull().unique(),
  phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }),
  role: userRoleEnum("role").default("GUEST").notNull(),
  canImpersonateUsers: boolean("can_impersonate_users").default(false).notNull(),
  tier: subscriptionTierEnum("tier").default("FREE").notNull(),
  stripeCustomerId: varchar("stripe_customer_id", { length: 100 }),
  stripeSubscriptionId: varchar("stripe_subscription_id", { length: 100 }),
  premiumExpiresAt: timestamp("premium_expires_at", { withTimezone: true }),
  guestPlusExpiresAt: timestamp("guest_plus_expires_at", { withTimezone: true }),
  guestPlusSubscriptionId: varchar("guest_plus_subscription_id", { length: 100 }),
  hostPlusExpiresAt: timestamp("host_plus_expires_at", { withTimezone: true }),
  hostPlusSubscriptionId: varchar("host_plus_subscription_id", { length: 100 }),
  adFreeExpiresAt: timestamp("ad_free_expires_at", { withTimezone: true }),
  adFreeSubscriptionId: varchar("ad_free_subscription_id", { length: 100 }),
  stripeConnectAccountId: varchar("stripe_connect_account_id", { length: 100 }),
  firstName: varchar("first_name", { length: 100 }).notNull(),
  lastName: varchar("last_name", { length: 100 }).notNull(),
  addressLine1: varchar("address_line1", { length: 255 }),
  addressLine2: varchar("address_line2", { length: 255 }),
  city: varchar("city", { length: 100 }),
  stateProvince: varchar("state_province", { length: 100 }),
  postalCode: varchar("postal_code", { length: 20 }),
  countryCode: varchar("country_code", { length: 2 }),
  birthDate: date("birth_date"),
  age: smallint("age"),
  vacationExperiences: jsonb("vacation_experiences").$type<string[] | null>(),
  defaultPricingStrategy: jsonb("default_pricing_strategy").$type<{
    pricingStrategy:
      | "FIXED_BASE"
      | "WEEKEND_PREMIUM"
      | "SEASONAL_AND_HOLIDAY"
      | "LENGTH_OF_STAY"
      | "SMART_BALANCED"
      | "AI_DYNAMIC";
    weekendPremiumPercent: number;
    weekendDays: number[];
    weeklyDiscountPercent: number;
    monthlyDiscountPercent: number;
    minNights: number;
    maxNights: number;
    aiPriceAdjustmentType?: "DOLLARS" | "PERCENT";
    aiPriceAdjustmentValue?: number;
    aiPricingProfileDefaults?: HostDefaultAiPricingProfile;
  } | null>(),
  defaultCancellationPolicy: cancellationPolicyEnum("default_cancellation_policy"),
  avatarUrl: text("avatar_url"),
  emailNotificationsEnabled: boolean("email_notifications_enabled").default(true).notNull(),
  smsNotificationsEnabled: boolean("sms_notifications_enabled").default(true).notNull(),
  communicationPreferences: jsonb("communication_preferences").$type<
    CommunicationPreferenceChannel[] | null
  >(),
  communicationPreferenceNote: varchar("communication_preference_note", { length: 200 }),
  defaultManagementMode: varchar("default_management_mode", { length: 20 })
    .$type<"VMP" | "OWNERREZ">()
    .default("VMP")
    .notNull(),
  ownerrezUserId: varchar("ownerrez_user_id", { length: 64 }),
  ownerrezAccessToken: text("ownerrez_access_token"),
  ownerrezRefreshToken: text("ownerrez_refresh_token"),
  ownerrezTokenExpiresAt: timestamp("ownerrez_token_expires_at", { withTimezone: true }),
  ownerrezConnectedAt: timestamp("ownerrez_connected_at", { withTimezone: true }),
  pricelabsUserToken: varchar("pricelabs_user_token", { length: 255 }),
  pricelabsConnectedAt: timestamp("pricelabs_connected_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const properties = pgTable("properties", {
  id: uuid("id").defaultRandom().primaryKey(),
  hostId: uuid("host_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  title: varchar("title", { length: 150 }).notNull(),
  description: text("description").notNull(),
  propertyType: varchar("property_type", { length: 50 }).notNull(),
  addressLine1: varchar("address_line1", { length: 255 }).notNull(),
  addressLine2: varchar("address_line2", { length: 255 }),
  city: varchar("city", { length: 100 }).notNull(),
  stateProvince: varchar("state_province", { length: 100 }).notNull(),
  postalCode: varchar("postal_code", { length: 20 }).notNull(),
  countryCode: varchar("country_code", { length: 2 }).notNull(),
  location: geographyPoint("location").notNull(),
  maxGuests: smallint("max_guests").notNull(),
  bedrooms: smallint("bedrooms").notNull(),
  beds: smallint("beds").notNull(),
  bedConfigurations: jsonb("bed_configurations")
    .$type<
      Array<{
        id?: string | undefined;
        bedType: string;
        quantity: number;
        sleepCapacity: number;
        roomLabel?: string | null | undefined;
      }>
    >()
    .default([])
    .notNull(),
  bathrooms: numeric("bathrooms", { precision: 3, scale: 1 }).notNull(),
  baseNightlyRateCents: integer("base_nightly_rate_cents").notNull(),
  pricingStrategy: varchar("pricing_strategy", { length: 40 })
    .default("FIXED_BASE")
    .notNull(),
  weekendNightlyRateCents: integer("weekend_nightly_rate_cents"),
  weekendDays: jsonb("weekend_days").$type<number[]>().default([5, 6]).notNull(),
  weeklyDiscountPercent: smallint("weekly_discount_percent").default(0).notNull(),
  monthlyDiscountPercent: smallint("monthly_discount_percent").default(0).notNull(),
  minNights: smallint("min_nights").default(1).notNull(),
  maxNights: smallint("max_nights").default(30).notNull(),
  aiSuggestedNightlyRateCents: integer("ai_suggested_nightly_rate_cents"),
  aiPriceAdjustmentType: varchar("ai_price_adjustment_type", { length: 16 })
    .default("DOLLARS")
    .notNull(),
  aiPriceAdjustmentValue: integer("ai_price_adjustment_value").default(0).notNull(),
  aiMinNightlyRateCents: integer("ai_min_nightly_rate_cents"),
  aiMaxNightlyRateCents: integer("ai_max_nightly_rate_cents"),
  aiPricingRationale: text("ai_pricing_rationale"),
  aiPricingUpdatedAt: timestamp("ai_pricing_updated_at", { withTimezone: true }),
  aiPricingProfile: jsonb("ai_pricing_profile").$type<AiPricingProfile | null>(),
  cleaningFeeCents: integer("cleaning_fee_cents").default(0).notNull(),
  securityDepositCents: integer("security_deposit_cents").default(0).notNull(),
  cancellationPolicy: cancellationPolicyEnum("cancellation_policy").default("MODERATE").notNull(),
  amenities: jsonb("amenities").$type<string[]>().default([]).notNull(),
  vacationExperiences: jsonb("vacation_experiences").$type<string[]>().default([]).notNull(),
  status: propertyStatusEnum("status").default("DRAFT").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  featuredUntil: timestamp("featured_until", { withTimezone: true }),
  featuredSubscriptionId: varchar("featured_subscription_id", { length: 100 }),
  airbnbIcalUrl: text("airbnb_ical_url"),
  vrboIcalUrl: text("vrbo_ical_url"),
  managementMode: varchar("management_mode", { length: 20 })
    .$type<"VMP" | "OWNERREZ">()
    .default("VMP")
    .notNull(),
  ownerrezPropertyId: varchar("ownerrez_property_id", { length: 64 }),
  ownerrezIcalUrl: text("ownerrez_ical_url"),
  ownerrezSyncedAt: timestamp("ownerrez_synced_at", { withTimezone: true }),
  ownerrezSyncError: text("ownerrez_sync_error"),
  pricingSource: varchar("pricing_source", { length: 20 })
    .$type<"VMP" | "OWNERREZ" | "PRICELABS">()
    .default("VMP")
    .notNull(),
  pricelabsListingId: varchar("pricelabs_listing_id", { length: 120 }),
  pricelabsSyncedAt: timestamp("pricelabs_synced_at", { withTimezone: true }),
  pricelabsSyncError: text("pricelabs_sync_error"),
  icalExportToken: varchar("ical_export_token", { length: 64 }),
  externalCalendarSyncedAt: timestamp("external_calendar_synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const bookings = pgTable("bookings", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id").notNull().references(() => properties.id, { onDelete: "restrict" }),
  guestId: uuid("guest_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  stayDates: daterange("stay_dates").notNull(),
  guestCount: smallint("guest_count").notNull(),
  nightlyRateSnapshotCents: integer("nightly_rate_snapshot_cents").notNull(),
  pricingStrategySnapshot: varchar("pricing_strategy_snapshot", { length: 40 }),
  cleaningFeeSnapshotCents: integer("cleaning_fee_snapshot_cents").notNull(),
  cancellationPolicySnapshot: cancellationPolicyEnum("cancellation_policy_snapshot")
    .default("MODERATE")
    .notNull(),
  cancellationPolicyTermsSnapshot: jsonb("cancellation_policy_terms_snapshot")
    .$type<CancellationPolicyTerms>()
    .notNull(),
  serviceFeeCents: integer("service_fee_cents").notNull(),
  taxTotalCents: integer("tax_total_cents").default(0).notNull(),
  taxLineItemsSnapshot: jsonb("tax_line_items_snapshot")
    .$type<
      Array<{
        ruleId: string;
        name: string;
        taxType: "PERCENTAGE" | "FLAT_PER_NIGHT" | "FLAT_PER_STAY";
        rateBasisPoints: number;
        flatAmountCents: number;
        amountCents: number;
      }>
    >()
    .default([])
    .notNull(),
  totalAmountCents: integer("total_amount_cents").notNull(),
  status: bookingStatusEnum("status").default("PENDING_PAYMENT").notNull(),
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 100 }).unique(),
  payoutStatus: bookingPayoutStatusEnum("payout_status").default("HELD").notNull(),
  payoutTransferId: varchar("payout_transfer_id", { length: 100 }).unique(),
  payoutAt: timestamp("payout_at", { withTimezone: true }),
  payoutAttemptCount: integer("payout_attempt_count").default(0).notNull(),
  ownerrezBookingId: varchar("ownerrez_booking_id", { length: 64 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const propertyCalendarBlocks = pgTable("property_calendar_blocks", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id").notNull().references(() => properties.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").unique().references(() => bookings.id, { onDelete: "cascade" }),
  blockedDates: daterange("blocked_dates").notNull(),
  reason: calendarBlockReasonEnum("reason").notNull(),
  externalSource: varchar("external_source", { length: 20 }),
  notes: varchar("notes", { length: 255 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const propertyDateRestrictions = pgTable("property_date_restrictions", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  restrictedDate: date("restricted_date").notNull(),
  noCheckIn: boolean("no_check_in").default(true).notNull(),
  noCheckOut: boolean("no_check_out").default(true).notNull(),
  repeatAnnually: boolean("repeat_annually").default(false).notNull(),
  label: varchar("label", { length: 100 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const bookingChangeRequests = pgTable("booking_change_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "cascade" }),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  guestId: uuid("guest_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  hostId: uuid("host_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  currentStayDates: daterange("current_stay_dates").notNull(),
  requestedStayDates: daterange("requested_stay_dates").notNull(),
  currentGuestCount: smallint("current_guest_count").notNull(),
  requestedGuestCount: smallint("requested_guest_count").notNull(),
  previousTotalCents: integer("previous_total_cents").notNull(),
  proposedTotalCents: integer("proposed_total_cents").notNull(),
  priceDifferenceCents: integer("price_difference_cents").default(0).notNull(),
  proposedNightlyRateSnapshotCents: integer("proposed_nightly_rate_snapshot_cents").notNull(),
  proposedServiceFeeCents: integer("proposed_service_fee_cents").notNull(),
  proposedTaxTotalCents: integer("proposed_tax_total_cents").default(0).notNull(),
  proposedTaxLineItemsSnapshot: jsonb("proposed_tax_line_items_snapshot")
    .$type<
      Array<{
        ruleId: string;
        name: string;
        taxType: "PERCENTAGE" | "FLAT_PER_NIGHT" | "FLAT_PER_STAY";
        rateBasisPoints: number;
        flatAmountCents: number;
        amountCents: number;
      }>
    >()
    .default([])
    .notNull(),
  guestNote: text("guest_note"),
  hostResponseNote: text("host_response_note"),
  status: varchar("status", { length: 24 }).default("PENDING").notNull(),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const adCampaigns = pgTable("ad_campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  advertiserUserId: uuid("advertiser_user_id").references(() => users.id, { onDelete: "set null" }),
  propertyId: uuid("property_id").references(() => properties.id, { onDelete: "cascade" }),
  sourceType: adSourceTypeEnum("source_type").default("USER_PAID").notNull(),
  placement: adPlacementEnum("placement").notNull(),
  title: varchar("title", { length: 150 }).notNull(),
  imageUrl: text("image_url").notNull(),
  targetUrl: text("target_url").notNull(),
  activeWindow: tstzrange("active_window").notNull(),
  amountPaidCents: integer("amount_paid_cents").notNull(),
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 100 }).unique(),
  status: adStatusEnum("status").default("PENDING_PAYMENT").notNull(),
  impressionsCount: bigint("impressions_count", { mode: "number" }).default(0).notNull(),
  clicksCount: bigint("clicks_count", { mode: "number" }).default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const platformPricing = pgTable("platform_pricing", {
  id: varchar("id", { length: 20 }).primaryKey(),
  bookingServiceFeeBasisPoints: integer("booking_service_fee_basis_points").notNull(),
  premiumMonthlyPriceCents: integer("premium_monthly_price_cents").notNull(),
  premiumAnnualPriceCents: integer("premium_annual_price_cents").notNull(),
  hostPlusMonthlyPriceCents: integer("host_plus_monthly_price_cents")
    .default(999)
    .notNull(),
  hostPlusAnnualPriceCents: integer("host_plus_annual_price_cents")
    .default(9900)
    .notNull(),
  adFreeMonthlyPriceCents: integer("ad_free_monthly_price_cents")
    .default(299)
    .notNull(),
  adFreeAnnualPriceCents: integer("ad_free_annual_price_cents")
    .default(2499)
    .notNull(),
  guestPlusBookingFeeDiscountPercent: smallint("guest_plus_booking_fee_discount_percent")
    .default(20)
    .notNull(),
  guestPlusAdDiscountPercent: smallint("guest_plus_ad_discount_percent")
    .default(10)
    .notNull(),
  guestPlusFeaturedDiscountPercent: smallint("guest_plus_featured_discount_percent")
    .default(0)
    .notNull(),
  hostPlusBookingFeeDiscountPercent: smallint("host_plus_booking_fee_discount_percent")
    .default(0)
    .notNull(),
  hostPlusFeaturedDiscountPercent: smallint("host_plus_featured_discount_percent")
    .default(10)
    .notNull(),
  hostPlusAdDiscountPercent: smallint("host_plus_ad_discount_percent")
    .default(10)
    .notNull(),
  adHomeHeroDailyPriceCents: integer("ad_home_hero_daily_price_cents").notNull(),
  adSearchTopDailyPriceCents: integer("ad_search_top_daily_price_cents").notNull(),
  adListingSidebarDailyPriceCents: integer("ad_listing_sidebar_daily_price_cents").notNull(),
  featuredPropertyMonthlyPriceCents: integer("featured_property_monthly_price_cents")
    .default(1900)
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cancellationPolicySettings = pgTable("cancellation_policy_settings", {
  policyTier: cancellationPolicyEnum("policy_tier").primaryKey(),
  fullRefundHoursBeforeCheckIn: integer("full_refund_hours_before_check_in").notNull(),
  partialRefundMinimumHoursBeforeCheckIn: integer(
    "partial_refund_minimum_hours_before_check_in"
  ).notNull(),
  partialAccommodationRefundPercent: integer("partial_accommodation_refund_percent").notNull(),
  partialCleaningRefundPercent: integer("partial_cleaning_refund_percent").notNull(),
  serviceFeeRefundOnFull: boolean("service_fee_refund_on_full").notNull(),
  bookingGracePeriodHours: integer("booking_grace_period_hours").notNull(),
  bookingGraceMinimumHoursBeforeCheckIn: integer(
    "booking_grace_minimum_hours_before_check_in"
  ).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const aiKnowledgeDocs = pgTable("ai_knowledge_docs", {
  id: uuid("id").defaultRandom().primaryKey(),
  category: varchar("category", { length: 50 }).notNull(),
  title: varchar("title", { length: 200 }).notNull(),
  content: text("content").notNull(),
  embedding: vector768("embedding"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const aiChatSessions = pgTable("ai_chat_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 150 }).default("New Conversation").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const aiChatMessages = pgTable("ai_chat_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  sessionId: uuid("session_id").notNull().references(() => aiChatSessions.id, { onDelete: "cascade" }),
  role: aiMessageRoleEnum("role").notNull(),
  content: text("content"),
  toolName: varchar("tool_name", { length: 100 }),
  toolPayload: jsonb("tool_payload").$type<Record<string, any>>(),
  requiresConfirmation: boolean("requires_confirmation").default(false).notNull(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const propertyPhotos = pgTable("property_photos", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  storageUrl: text("storage_url").notNull(),
  caption: varchar("caption", { length: 255 }),
  displayOrder: smallint("display_order").default(0).notNull(),
  isCover: boolean("is_cover").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const propertyPhotoSeasons = pgTable("property_photo_seasons", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 80 }).notNull(),
  startMonth: smallint("start_month").notNull(),
  startDay: smallint("start_day").notNull(),
  endMonth: smallint("end_month").notNull(),
  endDay: smallint("end_day").notNull(),
  heroPhotoId: uuid("hero_photo_id").references(() => propertyPhotos.id, {
    onDelete: "set null",
  }),
  photoOrder: jsonb("photo_order").$type<string[]>().default([]).notNull(),
  displayOrder: smallint("display_order").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const propertyRateOverrides = pgTable("property_rate_overrides", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  dateRange: daterange("date_range").notNull(),
  nightlyRateCents: integer("nightly_rate_cents").notNull(),
  label: varchar("label", { length: 100 }),
  minNights: smallint("min_nights"),
  pricingMode: varchar("pricing_mode", { length: 20 }).default("FIXED").notNull(),
  aiSuggestedRateCents: integer("ai_suggested_rate_cents"),
  adjustmentType: varchar("adjustment_type", { length: 16 }).default("DOLLARS").notNull(),
  adjustmentValue: integer("adjustment_value").default(0).notNull(),
  aiRationale: text("ai_rationale"),
  repeatAnnually: boolean("repeat_annually").default(false).notNull(),
  aiLastRefreshedAt: timestamp("ai_last_refreshed_at", { withTimezone: true }),
  aiRefreshedForStartDate: date("ai_refreshed_for_start_date"),
});

export const propertyTaxRules = pgTable("property_tax_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 120 }).notNull(),
  taxType: varchar("tax_type", { length: 24 }).default("PERCENTAGE").notNull(),
  rateBasisPoints: integer("rate_basis_points").default(0).notNull(),
  flatAmountCents: integer("flat_amount_cents").default(0).notNull(),
  appliesToCleaningFee: boolean("applies_to_cleaning_fee").default(true).notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const reviews = pgTable("reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  bookingId: uuid("booking_id")
    .notNull()
    .unique()
    .references(() => bookings.id, { onDelete: "cascade" }),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  reviewerId: uuid("reviewer_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  rating: smallint("rating").notNull(),
  comment: text("comment"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const tripJournals = pgTable("trip_journals", {
  id: uuid("id").defaultRandom().primaryKey(),
  bookingId: uuid("booking_id")
    .notNull()
    .unique()
    .references(() => bookings.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 160 }).notNull(),
  contentHtml: text("content_html").default("").notNull(),
  shareSlug: varchar("share_slug", { length: 32 }).notNull().unique(),
  isShared: boolean("is_shared").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const propertyJournalHighlights = pgTable("property_journal_highlights", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  journalId: uuid("journal_id").references(() => tripJournals.id, { onDelete: "set null" }),
  headline: varchar("headline", { length: 120 }).notNull(),
  highlightText: varchar("highlight_text", { length: 500 }).notNull(),
  guestFirstName: varchar("guest_first_name", { length: 100 }),
  stayMonthLabel: varchar("stay_month_label", { length: 40 }),
  isSelected: boolean("is_selected").default(false).notNull(),
  displayOrder: smallint("display_order").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userFeeDiscounts = pgTable("user_fee_discounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  bookingServiceFeeDiscountPercent: smallint("booking_service_fee_discount_percent")
    .default(0)
    .notNull(),
  premiumMembershipDiscountPercent: smallint("premium_membership_discount_percent")
    .default(0)
    .notNull(),
  featuredPropertyDiscountPercent: smallint("featured_property_discount_percent")
    .default(0)
    .notNull(),
  adCampaignDiscountPercent: smallint("ad_campaign_discount_percent")
    .default(0)
    .notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userGroups = pgTable("user_groups", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 100 }).notNull().unique(),
  description: text("description"),
  bookingServiceFeeDiscountPercent: smallint("booking_service_fee_discount_percent")
    .default(0)
    .notNull(),
  premiumMembershipDiscountPercent: smallint("premium_membership_discount_percent")
    .default(0)
    .notNull(),
  featuredPropertyDiscountPercent: smallint("featured_property_discount_percent")
    .default(0)
    .notNull(),
  adCampaignDiscountPercent: smallint("ad_campaign_discount_percent")
    .default(0)
    .notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userGroupMembers = pgTable("user_group_members", {
  id: uuid("id").defaultRandom().primaryKey(),
  groupId: uuid("group_id")
    .notNull()
    .references(() => userGroups.id, { onDelete: "cascade" }),
  email: varchar("email", { length: 255 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const systemMessages = pgTable("system_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  message: text("message").notNull(),
  tone: varchar("tone", { length: 20 }).default("INFO").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const conversations = pgTable("conversations", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").references(() => bookings.id, { onDelete: "set null" }),
  guestId: uuid("guest_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  hostId: uuid("host_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  subject: varchar("subject", { length: 160 }).notNull(),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).defaultNow().notNull(),
  guestLastReadAt: timestamp("guest_last_read_at", { withTimezone: true }),
  hostLastReadAt: timestamp("host_last_read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const conversationMessages = pgTable("conversation_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  senderId: uuid("sender_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  body: text("body").notNull(),
  isAutomated: boolean("is_automated").default(false).notNull(),
  automationTrigger: varchar("automation_trigger", { length: 40 }),
  sentViaEmail: boolean("sent_via_email").default(false).notNull(),
  sentViaSms: boolean("sent_via_sms").default(false).notNull(),
  emailDeliveryStatus: varchar("email_delivery_status", { length: 24 }),
  smsDeliveryStatus: varchar("sms_delivery_status", { length: 24 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const hostMessageTemplates = pgTable("host_message_templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  hostId: uuid("host_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  propertyId: uuid("property_id").references(() => properties.id, { onDelete: "cascade" }),
  triggerType: varchar("trigger_type", { length: 40 }).notNull(),
  anchorEvent: varchar("anchor_event", { length: 32 }),
  offsetHours: integer("offset_hours").default(0).notNull(),
  minStayNights: smallint("min_stay_nights"),
  title: varchar("title", { length: 120 }).notNull(),
  bodyTemplate: text("body_template").notNull(),
  isEnabled: boolean("is_enabled").default(true).notNull(),
  sendEmail: boolean("send_email").default(true).notNull(),
  sendSms: boolean("send_sms").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const automatedMessageDispatches = pgTable("automated_message_dispatches", {
  id: uuid("id").defaultRandom().primaryKey(),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "cascade" }),
  templateId: uuid("template_id").references(() => hostMessageTemplates.id, {
    onDelete: "set null",
  }),
  triggerType: varchar("trigger_type", { length: 40 }).notNull(),
  conversationMessageId: uuid("conversation_message_id").references(
    () => conversationMessages.id,
    { onDelete: "set null" }
  ),
  dispatchedAt: timestamp("dispatched_at", { withTimezone: true }).defaultNow().notNull(),
});

export const searchDemandSignals = pgTable("search_demand_signals", {
  id: uuid("id").defaultRandom().primaryKey(),
  city: varchar("city", { length: 120 }).notNull(),
  stateProvince: varchar("state_province", { length: 60 }).notNull(),
  stayDates: daterange("stay_dates").notNull(),
  guestCount: smallint("guest_count"),
  searchedAt: timestamp("searched_at", { withTimezone: true }).defaultNow().notNull(),
});