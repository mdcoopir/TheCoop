import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  smallint,
  integer,
  bigint,
  numeric,
  boolean,
  jsonb,
  customType,
} from "drizzle-orm/pg-core";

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
export const userRoleEnum = pgEnum("user_role", ["TENANT", "LANDLORD", "BOTH", "ADMIN"]);
export const subscriptionTierEnum = pgEnum("subscription_tier", ["FREE", "PREMIUM"]);
export const propertyStatusEnum = pgEnum("property_status", ["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]);
export const bookingStatusEnum = pgEnum("booking_status", ["PENDING_PAYMENT", "CONFIRMED", "CANCELLED", "COMPLETED"]);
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
  role: userRoleEnum("role").default("TENANT").notNull(),
  tier: subscriptionTierEnum("tier").default("FREE").notNull(),
  stripeCustomerId: varchar("stripe_customer_id", { length: 100 }),
  stripeSubscriptionId: varchar("stripe_subscription_id", { length: 100 }),
  premiumExpiresAt: timestamp("premium_expires_at", { withTimezone: true }),
  stripeConnectAccountId: varchar("stripe_connect_account_id", { length: 100 }),
  firstName: varchar("first_name", { length: 100 }).notNull(),
  lastName: varchar("last_name", { length: 100 }).notNull(),
  avatarUrl: text("avatar_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const properties = pgTable("properties", {
  id: uuid("id").defaultRandom().primaryKey(),
  landlordId: uuid("landlord_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  title: varchar("title", { length: 150 }).notNull(),
  description: text("description").notNull(),
  propertyType: varchar("property_type", { length: 50 }).notNull(),
  addressLine1: varchar("address_line1", { length: 255 }).notNull(),
  city: varchar("city", { length: 100 }).notNull(),
  stateProvince: varchar("state_province", { length: 100 }).notNull(),
  postalCode: varchar("postal_code", { length: 20 }).notNull(),
  countryCode: varchar("country_code", { length: 2 }).notNull(),
  location: geographyPoint("location").notNull(),
  maxGuests: smallint("max_guests").notNull(),
  bedrooms: smallint("bedrooms").notNull(),
  beds: smallint("beds").notNull(),
  bathrooms: numeric("bathrooms", { precision: 3, scale: 1 }).notNull(),
  baseNightlyRateCents: integer("base_nightly_rate_cents").notNull(),
  cleaningFeeCents: integer("cleaning_fee_cents").default(0).notNull(),
  securityDepositCents: integer("security_deposit_cents").default(0).notNull(),
  amenities: jsonb("amenities").$type<string[]>().default([]).notNull(),
  status: propertyStatusEnum("status").default("DRAFT").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const bookings = pgTable("bookings", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id").notNull().references(() => properties.id, { onDelete: "restrict" }),
  tenantId: uuid("tenant_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  stayDates: daterange("stay_dates").notNull(),
  guestCount: smallint("guest_count").notNull(),
  nightlyRateSnapshotCents: integer("nightly_rate_snapshot_cents").notNull(),
  cleaningFeeSnapshotCents: integer("cleaning_fee_snapshot_cents").notNull(),
  serviceFeeCents: integer("service_fee_cents").notNull(),
  totalAmountCents: integer("total_amount_cents").notNull(),
  status: bookingStatusEnum("status").default("PENDING_PAYMENT").notNull(),
  stripePaymentIntentId: varchar("stripe_payment_intent_id", { length: 100 }).unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const propertyCalendarBlocks = pgTable("property_calendar_blocks", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id").notNull().references(() => properties.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").unique().references(() => bookings.id, { onDelete: "cascade" }),
  blockedDates: daterange("blocked_dates").notNull(),
  reason: calendarBlockReasonEnum("reason").notNull(),
  notes: varchar("notes", { length: 255 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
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

export const propertyRateOverrides = pgTable("property_rate_overrides", {
  id: uuid("id").defaultRandom().primaryKey(),
  propertyId: uuid("property_id")
    .notNull()
    .references(() => properties.id, { onDelete: "cascade" }),
  dateRange: daterange("date_range").notNull(),
  nightlyRateCents: integer("nightly_rate_cents").notNull(),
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