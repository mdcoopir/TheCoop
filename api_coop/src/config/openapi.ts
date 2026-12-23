import type { JsonObject } from "swagger-ui-express";

const bearerSecurity = [{ BearerAuth: [] }];

const idParam = (name = "id", description = "Resource UUID") => ({
  name,
  in: "path",
  required: true,
  description,
  schema: { type: "string" },
});

const jsonBody = (schema: JsonObject, required = true) => ({
  required,
  content: {
    "application/json": { schema },
  },
});

const stdResponses = (okDescription = "Success", includeAuthErrors = true): JsonObject => ({
  "200": { description: okDescription },
  "400": {
    description: "Validation or request error",
    content: {
      "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } },
    },
  },
  ...(includeAuthErrors
    ? {
        "401": { description: "Missing or invalid Firebase Bearer token" },
        "403": { description: "Forbidden (insufficient role, verification, or Plus tier)" },
      }
    : {}),
});

export const openApiSpec: JsonObject = {
  openapi: "3.0.3",
  info: {
    title: "Vacation Marketplace (TheCoop) API",
    version: "1.0.0",
    description:
      "REST API for Vacation Marketplace (TheCoop): property search, dynamic & AI pricing, Stripe bookings/subscriptions/Connect payouts, host financials, messaging, self-serve ads, AI RAG chat, and platform admin console.\n\n**Authentication:** Protected endpoints require a Firebase ID token in the `Authorization: Bearer <token>` header. Click **Authorize** above to test authenticated routes.",
  },
  servers: [{ url: "/", description: "Current API Server" }],
  tags: [
    { name: "Health", description: "Service liveness check" },
    { name: "Public Config", description: "Public platform pricing, policies, experiences & banners" },
    { name: "Users", description: "User profile sync & host default pricing preferences" },
    { name: "Properties", description: "Search, CRUD, calendar sync, blocks & rate overrides" },
    { name: "AI Pricing & Copy", description: "Host Plus AI Pricing Agent & AI Listing Copy Writer" },
    { name: "Bookings", description: "Reservation creation & payment confirmation" },
    { name: "Checkout & Subscriptions", description: "Stripe Checkout for bookings, memberships, boosts & ads" },
    { name: "Stripe Connect", description: "Host payout onboarding & account status" },
    { name: "Trips & Journals", description: "Guest trips, cancellations, reviews & Trip Journals" },
    { name: "Messages & Automations", description: "Guest/host inbox, AI reply drafts & scheduled templates" },
    { name: "Financials & Taxes", description: "Host RevPAR/earnings summary, CSV export & property tax rules" },
    { name: "Uploads", description: "GCS signed upload URLs & property photo management" },
    { name: "Ads", description: "Self-serve banner serving, click tracking & campaign management" },
    { name: "AI Assistant", description: "Vertex AI RAG streaming assistant" },
    { name: "Admin", description: "Platform Admin Console endpoints (ADMIN role required)" },
    { name: "Webhooks", description: "Inbound third-party webhooks (Stripe)" },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "Firebase Authentication ID token",
      },
    },
    schemas: {
      ErrorResponse: {
        type: "object",
        properties: {
          error: { type: "string" },
          code: { type: "string" },
          details: { type: "object", additionalProperties: true },
        },
      },
      GenerateCopyInput: {
        type: "object",
        properties: {
          addressLine1: { type: "string", nullable: true, example: "257 Clubhouse Dr #13" },
          city: { type: "string", nullable: true, example: "Branson" },
          stateProvince: { type: "string", nullable: true, example: "MO" },
          postalCode: { type: "string", nullable: true, example: "65616" },
          countryCode: { type: "string", nullable: true, example: "US" },
          propertyType: {
            type: "string",
            nullable: true,
            enum: ["entire_home", "cabin", "condo", "private_room", "villa"],
          },
          bedrooms: { type: "integer", nullable: true },
          bathrooms: { type: "number", nullable: true },
          beds: { type: "integer", nullable: true },
          maxGuests: { type: "integer", nullable: true },
          amenities: { type: "array", items: { type: "string" } },
          preferredStyle: {
            type: "string",
            enum: ["ALL", "WARM_WELCOMING", "LUXURY_BOUTIQUE", "ADVENTURE_LOCAL", "SHORT_PUNCHY"],
          },
          extraNotes: { type: "string", nullable: true },
        },
      },
      AiPricingEstimateInput: {
        type: "object",
        required: ["city", "stateProvince", "propertyType", "bedrooms", "bathrooms", "maxGuests"],
        properties: {
          title: { type: "string" },
          propertyType: { type: "string", example: "condo" },
          addressLine1: { type: "string", example: "257 Clubhouse Dr #13" },
          city: { type: "string", example: "Branson" },
          stateProvince: { type: "string", example: "MO" },
          postalCode: { type: "string", example: "65616" },
          bedrooms: { type: "integer", example: 1 },
          bathrooms: { type: "number", example: 1 },
          maxGuests: { type: "integer", example: 4 },
          amenities: { type: "array", items: { type: "string" } },
          currentBaseRateCents: { type: "integer", example: 8900 },
          minAcceptableRateCents: { type: "integer", nullable: true, example: 5000 },
          mode: { type: "string", enum: ["QUICK_BASE", "FULL"], default: "FULL" },
        },
      },
      BookingCreateInput: {
        type: "object",
        required: ["propertyId", "checkIn", "checkOut", "guestCount"],
        properties: {
          propertyId: { type: "string", format: "uuid" },
          checkIn: { type: "string", format: "date", example: "2027-07-03" },
          checkOut: { type: "string", format: "date", example: "2027-07-06" },
          guestCount: { type: "integer", minimum: 1, example: 4 },
        },
      },
      SystemMessageInput: {
        type: "object",
        required: ["title", "body", "tone"],
        properties: {
          title: { type: "string", example: "Scheduled Maintenance" },
          body: { type: "string", example: "Brief maintenance window tonight at 2 AM UTC." },
          tone: {
            type: "string",
            enum: ["INFO", "SUCCESS", "WARNING", "ALERT", "CELEBRATION"],
          },
          isActive: { type: "boolean", default: true },
          startsAt: { type: "string", format: "date-time", nullable: true },
          endsAt: { type: "string", format: "date-time", nullable: true },
        },
      },
    },
  },
  paths: {
    // ── HEALTH ───────────────────────────────────────────────────────────────
    "/health": {
      get: {
        tags: ["Health"],
        summary: "API health check",
        responses: stdResponses("Service is healthy", false),
      },
    },

    // ── PUBLIC CONFIG ────────────────────────────────────────────────────────
    "/api/pricing": {
      get: {
        tags: ["Public Config"],
        summary: "Get public platform pricing & member discount rates",
        responses: stdResponses("Current platform pricing configuration", false),
      },
    },
    "/api/cancellation-policies": {
      get: {
        tags: ["Public Config"],
        summary: "Get active Flexible / Moderate / Strict cancellation policy terms",
        responses: stdResponses("Cancellation policy terms", false),
      },
    },
    "/api/system-banner": {
      get: {
        tags: ["Public Config"],
        summary: "Get currently active system announcement banner(s)",
        responses: stdResponses("Active system banners", false),
      },
    },
    "/api/experiences": {
      get: {
        tags: ["Public Config"],
        summary: "List U.S. vacation experiences catalog",
        responses: stdResponses("Vacation experiences catalog", false),
      },
    },
    "/api/experiences/suggest": {
      get: {
        tags: ["Public Config"],
        summary: "Suggest vacation experiences for a property location & amenities",
        parameters: [
          { name: "city", in: "query", schema: { type: "string" } },
          { name: "state", in: "query", schema: { type: "string" } },
          { name: "propertyType", in: "query", schema: { type: "string" } },
        ],
        responses: stdResponses("Suggested vacation experiences", false),
      },
    },
    "/api/experiences/recommendations": {
      get: {
        tags: ["Public Config"],
        summary: "Get recommended vacation experiences for a user profile",
        responses: stdResponses("Recommended experiences", false),
      },
    },

    // ── USERS ────────────────────────────────────────────────────────────────
    "/api/users/me": {
      get: {
        tags: ["Users"],
        summary: "Get current authenticated user profile",
        security: bearerSecurity,
        responses: stdResponses("User profile"),
      },
      patch: {
        tags: ["Users"],
        summary: "Update current user profile & verification details",
        security: bearerSecurity,
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: stdResponses("Updated user profile"),
      },
    },
    "/api/users/sync": {
      post: {
        tags: ["Users"],
        summary: "Sync Firebase user record into database",
        security: bearerSecurity,
        requestBody: jsonBody({ type: "object", additionalProperties: true }, false),
        responses: stdResponses("Synced user profile"),
      },
    },
    "/api/users/me/default-pricing-strategy": {
      get: {
        tags: ["Users"],
        summary: "Get host's saved default pricing strategy",
        security: bearerSecurity,
        responses: stdResponses("Default pricing strategy"),
      },
      put: {
        tags: ["Users"],
        summary: "Save host's default pricing strategy",
        security: bearerSecurity,
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: stdResponses("Updated default pricing strategy"),
      },
    },

    // ── PROPERTIES ───────────────────────────────────────────────────────────
    "/api/properties/search": {
      get: {
        tags: ["Properties"],
        summary: "Search active properties by location, dates, guests, price, amenities & experience",
        parameters: [
          { name: "city", in: "query", schema: { type: "string" } },
          { name: "state", in: "query", schema: { type: "string" } },
          { name: "experience", in: "query", schema: { type: "string" } },
          { name: "checkIn", in: "query", schema: { type: "string", format: "date" } },
          { name: "checkOut", in: "query", schema: { type: "string", format: "date" } },
          { name: "guests", in: "query", schema: { type: "integer" } },
          { name: "maxPriceCents", in: "query", schema: { type: "integer" } },
          { name: "sort", in: "query", schema: { type: "string" } },
        ],
        responses: stdResponses("Search results", false),
      },
    },
    "/api/properties/search/stream": {
      get: {
        tags: ["Properties"],
        summary: "Stream property search results (SSE including external listings)",
        responses: stdResponses("Server-Sent Events search stream", false),
      },
    },
    "/api/properties/mine": {
      get: {
        tags: ["Properties"],
        summary: "List all properties owned by the authenticated host",
        security: bearerSecurity,
        responses: stdResponses("Host properties"),
      },
    },
    "/api/properties": {
      post: {
        tags: ["Properties"],
        summary: "Create a new property listing (saved as DRAFT)",
        security: bearerSecurity,
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: stdResponses("Property created"),
      },
    },
    "/api/properties/{id}": {
      get: {
        tags: ["Properties"],
        summary: "Get public property detail, photos, calendar & highlights",
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Property details", false),
      },
      put: {
        tags: ["Properties"],
        summary: "Update an existing property listing",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: stdResponses("Property updated"),
      },
      delete: {
        tags: ["Properties"],
        summary: "Archive a property listing (3-year retention before permanent deletion)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Property archived"),
      },
    },
    "/api/properties/{id}/edit": {
      get: {
        tags: ["Properties"],
        summary: "Load full editable property data for the host",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Editable property payload"),
      },
    },
    "/api/properties/{id}/status": {
      patch: {
        tags: ["Properties"],
        summary: "Change property status (DRAFT, ACTIVE, PAUSED, restore ARCHIVED)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        requestBody: jsonBody({
          type: "object",
          required: ["status"],
          properties: { status: { type: "string", enum: ["DRAFT", "ACTIVE", "PAUSED"] } },
        }),
        responses: stdResponses("Status updated"),
      },
    },
    "/api/properties/{id}/cancellation-policy": {
      patch: {
        tags: ["Properties"],
        summary: "Update property cancellation policy tier",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Cancellation policy updated"),
      },
    },
    "/api/properties/{id}/experiences": {
      patch: {
        tags: ["Properties"],
        summary: "Update property vacation experiences (up to 7)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Experiences updated"),
      },
    },
    "/api/properties/{id}/calendar/refresh": {
      get: {
        tags: ["Properties"],
        summary: "Refresh live calendar availability & rate overrides for a property",
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Updated calendar payload", false),
      },
    },
    "/api/properties/{id}/calendar.ics": {
      get: {
        tags: ["Properties"],
        summary: "Export property iCalendar (.ics) feed",
        parameters: [
          idParam("id", "Property ID"),
          { name: "token", in: "query", required: true, schema: { type: "string" } },
        ],
        responses: stdResponses("iCalendar feed", false),
      },
    },
    "/api/properties/{id}/calendar-sync": {
      patch: {
        tags: ["Properties"],
        summary: "Save Airbnb / Vrbo iCal URLs for external calendar sync",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Calendar sync URLs saved"),
      },
      post: {
        tags: ["Properties"],
        summary: "Trigger immediate external iCal calendar sync",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Calendar synced"),
      },
    },
    "/api/properties/{id}/host-calendar": {
      get: {
        tags: ["Properties"],
        summary: "Load full host calendar (bookings, manual & synced blocks, custom rate overrides)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Host property calendar data"),
      },
    },
    "/api/properties/{id}/calendar/blocks": {
      post: {
        tags: ["Properties"],
        summary: "Create a manual owner/maintenance date block",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Date block created"),
      },
    },
    "/api/properties/{id}/calendar/blocks/{blockId}": {
      delete: {
        tags: ["Properties"],
        summary: "Remove a manual date block",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID"), idParam("blockId", "Block ID")],
        responses: stdResponses("Date block removed"),
      },
    },
    "/api/properties/{id}/pricing-strategy": {
      get: {
        tags: ["Properties"],
        summary: "Get property pricing strategy & seasonal rate overrides",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Property pricing strategy"),
      },
      put: {
        tags: ["Properties"],
        summary: "Update property pricing strategy & AI pricing profile",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: stdResponses("Pricing strategy updated"),
      },
    },
    "/api/properties/{id}/rate-overrides": {
      post: {
        tags: ["Properties"],
        summary: "Add a seasonal or holiday rate override window",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: stdResponses("Rate override added"),
      },
    },
    "/api/properties/{id}/rate-overrides/refresh-ai": {
      post: {
        tags: ["Properties"],
        summary: "Refresh AI-adjusted seasonal override rates (Host Plus)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("AI seasonal overrides refreshed"),
      },
    },
    "/api/properties/{id}/rate-overrides/{overrideId}": {
      delete: {
        tags: ["Properties"],
        summary: "Delete a seasonal/holiday rate override",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID"), idParam("overrideId", "Override ID")],
        responses: stdResponses("Rate override deleted"),
      },
    },
    "/api/properties/{id}/journal-highlights": {
      get: {
        tags: ["Properties"],
        summary: "List extracted guest Trip Journal highlights for a property",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Journal highlights"),
      },
    },
    "/api/properties/{id}/journal-highlights/extract": {
      post: {
        tags: ["Properties"],
        summary: "Run AI extraction of guest Trip Journal highlights (Host Plus)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Extracted highlights"),
      },
    },
    "/api/properties/{id}/journal-highlights/selection": {
      put: {
        tags: ["Properties"],
        summary: "Save selected public Trip Journal highlights for a property",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Highlight selection saved"),
      },
    },
    "/api/properties/lookup-address": {
      get: {
        tags: ["Properties"],
        summary: "Derive city, state & coordinates from street address + postal code",
        security: bearerSecurity,
        parameters: [
          { name: "postalCode", in: "query", required: true, schema: { type: "string" } },
          { name: "addressLine1", in: "query", schema: { type: "string" } },
          { name: "countryCode", in: "query", schema: { type: "string", default: "US" } },
        ],
        responses: stdResponses("Resolved address & coordinates"),
      },
    },
    "/api/properties/suggest-addresses": {
      get: {
        tags: ["Properties"],
        summary: "Autocomplete street address suggestions",
        security: bearerSecurity,
        parameters: [
          { name: "query", in: "query", required: true, schema: { type: "string" } },
          { name: "postalCode", in: "query", schema: { type: "string" } },
        ],
        responses: stdResponses("Address suggestions"),
      },
    },
    "/api/properties/import-listing/config": {
      get: {
        tags: ["Properties"],
        summary: "Get supported external listing importer configuration",
        security: bearerSecurity,
        responses: stdResponses("Importer config"),
      },
    },
    "/api/properties/import-listing": {
      post: {
        tags: ["Properties"],
        summary: "Import property draft details from an Airbnb, Vrbo, or Zillow URL",
        security: bearerSecurity,
        requestBody: jsonBody({
          type: "object",
          properties: { url: { type: "string" }, address: { type: "string" } },
        }),
        responses: stdResponses("Imported draft data"),
      },
    },
    "/api/properties/mock-calendar-targets": {
      get: {
        tags: ["Properties"],
        summary: "List properties eligible for test-only external calendar conflict simulation",
        security: bearerSecurity,
        responses: stdResponses("Mock calendar targets"),
      },
    },
    "/api/properties/{id}/calendar-sync/mock-booking": {
      post: {
        tags: ["Properties"],
        summary: "Add a mock Airbnb/Vrbo conflict range (non-production only)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Mock booking added"),
      },
      delete: {
        tags: ["Properties"],
        summary: "Clear mock Airbnb/Vrbo conflict ranges (non-production only)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        responses: stdResponses("Mock booking removed"),
      },
    },

    // ── AI PRICING & COPY ────────────────────────────────────────────────────
    "/api/properties/generate-copy": {
      post: {
        tags: ["AI Pricing & Copy"],
        summary: "Generate AI headlines, descriptions & online unit-verified capacity/amenities (Host Plus)",
        security: bearerSecurity,
        requestBody: jsonBody({ $ref: "#/components/schemas/GenerateCopyInput" }),
        responses: stdResponses("Generated headlines, descriptions & detected property details"),
      },
    },
    "/api/properties/ai-pricing-agent/estimate": {
      post: {
        tags: ["AI Pricing & Copy"],
        summary: "Run AI Smart Pricing Agent estimate (QUICK_BASE or FULL 365-day strategy, Host Plus)",
        security: bearerSecurity,
        requestBody: jsonBody({ $ref: "#/components/schemas/AiPricingEstimateInput" }),
        responses: stdResponses("AI market pricing estimate"),
      },
    },
    "/api/properties/{id}/pricing-strategy/ai-suggest": {
      post: {
        tags: ["AI Pricing & Copy"],
        summary: "Generate AI pricing strategy suggestions for an existing property (Host Plus)",
        security: bearerSecurity,
        parameters: [idParam("id", "Property ID")],
        requestBody: jsonBody({ type: "object", additionalProperties: true }, false),
        responses: stdResponses("AI pricing strategy recommendation"),
      },
    },

    // ── BOOKINGS ─────────────────────────────────────────────────────────────
    "/api/bookings": {
      post: {
        tags: ["Bookings"],
        summary: "Create a booking & Stripe PaymentIntent (locks dates immediately)",
        security: bearerSecurity,
        requestBody: jsonBody({ $ref: "#/components/schemas/BookingCreateInput" }),
        responses: stdResponses("Pending booking & PaymentIntent clientSecret"),
      },
    },
    "/api/bookings/{id}/confirm-payment": {
      post: {
        tags: ["Bookings"],
        summary: "Verify and confirm a booking after Stripe payment succeeds",
        security: bearerSecurity,
        parameters: [idParam("id", "Booking ID")],
        responses: stdResponses("Booking confirmed"),
      },
    },
    "/api/bookings/{id}/cancel-pending": {
      post: {
        tags: ["Bookings"],
        summary: "Release an unpaid pending booking lock",
        security: bearerSecurity,
        parameters: [idParam("id", "Booking ID")],
        responses: stdResponses("Pending booking released"),
      },
    },

    // ── CHECKOUT & SUBSCRIPTIONS ─────────────────────────────────────────────
    "/api/checkout/booking": {
      post: {
        tags: ["Checkout & Subscriptions"],
        summary: "Create Stripe Checkout session for a booking",
        security: bearerSecurity,
        responses: stdResponses("Stripe Checkout URL"),
      },
    },
    "/api/checkout/premium-subscription": {
      post: {
        tags: ["Checkout & Subscriptions"],
        summary: "Create Stripe Checkout session for Guest Plus, Host Plus, or Ad-Free subscription",
        security: bearerSecurity,
        requestBody: jsonBody({
          type: "object",
          properties: {
            plan: { type: "string", enum: ["GUEST_PLUS", "HOST_PLUS", "AD_FREE"] },
            interval: { type: "string", enum: ["MONTHLY", "ANNUAL"] },
          },
        }),
        responses: stdResponses("Stripe Checkout URL"),
      },
    },
    "/api/checkout/confirm-subscription": {
      post: {
        tags: ["Checkout & Subscriptions"],
        summary: "Confirm & sync active Stripe membership after checkout return",
        security: bearerSecurity,
        responses: stdResponses("Subscription synced"),
      },
    },
    "/api/checkout/featured-property": {
      post: {
        tags: ["Checkout & Subscriptions"],
        summary: "Create Stripe Checkout session to boost/feature a property",
        security: bearerSecurity,
        responses: stdResponses("Stripe Checkout URL"),
      },
    },
    "/api/checkout/ad-campaign": {
      post: {
        tags: ["Checkout & Subscriptions"],
        summary: "Create Stripe Checkout session for a self-serve banner ad campaign",
        security: bearerSecurity,
        responses: stdResponses("Stripe Checkout URL"),
      },
    },

    // ── STRIPE CONNECT ───────────────────────────────────────────────────────
    "/api/connect/onboard": {
      post: {
        tags: ["Stripe Connect"],
        summary: "Start or resume Stripe Connect Express host payout onboarding",
        security: bearerSecurity,
        responses: stdResponses("Stripe Connect onboarding URL"),
      },
    },
    "/api/connect/status": {
      get: {
        tags: ["Stripe Connect"],
        summary: "Check authenticated host's Stripe Connect payout readiness",
        security: bearerSecurity,
        responses: stdResponses("Stripe Connect account status"),
      },
    },

    // ── TRIPS & JOURNALS ─────────────────────────────────────────────────────
    "/api/trips/mine": {
      get: {
        tags: ["Trips & Journals"],
        summary: "List authenticated guest's bookings, reviews & Trip Journals",
        security: bearerSecurity,
        responses: stdResponses("Guest trips"),
      },
    },
    "/api/trips/shared/{slug}": {
      get: {
        tags: ["Trips & Journals"],
        summary: "View a publicly shared Trip Journal by slug",
        parameters: [idParam("slug", "Public share slug")],
        responses: stdResponses("Shared Trip Journal", false),
      },
    },
    "/api/trips/{id}/cancel": {
      post: {
        tags: ["Trips & Journals"],
        summary: "Cancel a reservation and process policy-based refund",
        security: bearerSecurity,
        parameters: [idParam("id", "Booking ID")],
        responses: stdResponses("Booking cancelled"),
      },
    },
    "/api/trips/{id}/review": {
      post: {
        tags: ["Trips & Journals"],
        summary: "Submit a rating & review for a stay",
        security: bearerSecurity,
        parameters: [idParam("id", "Booking ID")],
        responses: stdResponses("Review created"),
      },
    },
    "/api/trips/{id}/journal": {
      put: {
        tags: ["Trips & Journals"],
        summary: "Create or update Trip Journal rich-text entry & sharing toggle",
        security: bearerSecurity,
        parameters: [idParam("id", "Booking ID")],
        responses: stdResponses("Trip Journal saved"),
      },
    },
    "/api/trips/{id}/journal/ai-assist": {
      post: {
        tags: ["Trips & Journals"],
        summary: "Run Guest Plus AI writing tools on a Trip Journal",
        security: bearerSecurity,
        parameters: [idParam("id", "Booking ID")],
        responses: stdResponses("AI journal assist result"),
      },
    },

    // ── MESSAGES & AUTOMATIONS ───────────────────────────────────────────────
    "/api/messages/unread-count": {
      get: {
        tags: ["Messages & Automations"],
        summary: "Get unread message count for current user",
        security: bearerSecurity,
        responses: stdResponses("Unread count"),
      },
    },
    "/api/messages/conversations": {
      get: {
        tags: ["Messages & Automations"],
        summary: "List inbox conversations",
        security: bearerSecurity,
        responses: stdResponses("Conversation threads"),
      },
      post: {
        tags: ["Messages & Automations"],
        summary: "Start or fetch a conversation thread",
        security: bearerSecurity,
        responses: stdResponses("Conversation created"),
      },
    },
    "/api/messages/conversations/{id}": {
      get: {
        tags: ["Messages & Automations"],
        summary: "Read messages in a conversation",
        security: bearerSecurity,
        parameters: [idParam("id", "Conversation ID")],
        responses: stdResponses("Conversation messages"),
      },
    },
    "/api/messages/conversations/{id}/messages": {
      post: {
        tags: ["Messages & Automations"],
        summary: "Send a message in a conversation",
        security: bearerSecurity,
        parameters: [idParam("id", "Conversation ID")],
        responses: stdResponses("Message sent"),
      },
    },
    "/api/messages/conversations/{id}/ai-reply": {
      post: {
        tags: ["Messages & Automations"],
        summary: "Draft an AI reply suggestion for a host message thread (Host Plus)",
        security: bearerSecurity,
        parameters: [idParam("id", "Conversation ID")],
        responses: stdResponses("AI reply draft"),
      },
    },
    "/api/messages/automations": {
      get: {
        tags: ["Messages & Automations"],
        summary: "List host automated message templates",
        security: bearerSecurity,
        responses: stdResponses("Automation rules"),
      },
      put: {
        tags: ["Messages & Automations"],
        summary: "Create or update a host automated message rule",
        security: bearerSecurity,
        responses: stdResponses("Automation rule saved"),
      },
    },
    "/api/messages/automations/{id}": {
      delete: {
        tags: ["Messages & Automations"],
        summary: "Delete a host automated message rule",
        security: bearerSecurity,
        parameters: [idParam("id", "Automation ID")],
        responses: stdResponses("Automation deleted"),
      },
    },
    "/api/messages/automations/ai-draft": {
      post: {
        tags: ["Messages & Automations"],
        summary: "Generate an AI draft for an automated guest message template (Host Plus)",
        security: bearerSecurity,
        responses: stdResponses("AI template draft"),
      },
    },
    "/api/messages/automations/run-due": {
      post: {
        tags: ["Messages & Automations"],
        summary: "Trigger dispatch of due scheduled automated messages",
        security: bearerSecurity,
        responses: stdResponses("Due automations processed"),
      },
    },

    // ── FINANCIALS & TAXES ───────────────────────────────────────────────────
    "/api/financials/host/summary": {
      get: {
        tags: ["Financials & Taxes"],
        summary: "Get host earnings, RevPAR, occupancy & strategy performance summary",
        security: bearerSecurity,
        responses: stdResponses("Host financial summary"),
      },
    },
    "/api/financials/host/export.csv": {
      get: {
        tags: ["Financials & Taxes"],
        summary: "Download host earnings & tax CSV export",
        security: bearerSecurity,
        responses: stdResponses("CSV file"),
      },
    },
    "/api/financials/properties/{propertyId}/taxes": {
      get: {
        tags: ["Financials & Taxes"],
        summary: "List lodging/occupancy tax rules for a property",
        security: bearerSecurity,
        parameters: [idParam("propertyId", "Property ID")],
        responses: stdResponses("Property tax rules"),
      },
      post: {
        tags: ["Financials & Taxes"],
        summary: "Add a property tax rule",
        security: bearerSecurity,
        parameters: [idParam("propertyId", "Property ID")],
        responses: stdResponses("Tax rule created"),
      },
    },
    "/api/financials/properties/{propertyId}/taxes/{taxId}": {
      patch: {
        tags: ["Financials & Taxes"],
        summary: "Update a property tax rule",
        security: bearerSecurity,
        parameters: [idParam("propertyId", "Property ID"), idParam("taxId", "Tax Rule ID")],
        responses: stdResponses("Tax rule updated"),
      },
      delete: {
        tags: ["Financials & Taxes"],
        summary: "Delete a property tax rule",
        security: bearerSecurity,
        parameters: [idParam("propertyId", "Property ID"), idParam("taxId", "Tax Rule ID")],
        responses: stdResponses("Tax rule deleted"),
      },
    },

    // ── UPLOADS ──────────────────────────────────────────────────────────────
    "/api/uploads/signed-url": {
      post: {
        tags: ["Uploads"],
        summary: "Generate a Google Cloud Storage signed PUT URL for image uploads",
        security: bearerSecurity,
        responses: stdResponses("Signed upload URL & public URL"),
      },
    },
    "/api/uploads/property-photos": {
      post: {
        tags: ["Uploads"],
        summary: "Attach an uploaded GCS photo to a property",
        security: bearerSecurity,
        responses: stdResponses("Photo attached"),
      },
    },
    "/api/uploads/property-photos/{propertyId}/{photoId}": {
      delete: {
        tags: ["Uploads"],
        summary: "Delete a property photo",
        security: bearerSecurity,
        parameters: [idParam("propertyId", "Property ID"), idParam("photoId", "Photo ID")],
        responses: stdResponses("Photo deleted"),
      },
    },
    "/api/uploads/property-photos/{propertyId}/{photoId}/cover": {
      patch: {
        tags: ["Uploads"],
        summary: "Set a property photo as the cover photo",
        security: bearerSecurity,
        parameters: [idParam("propertyId", "Property ID"), idParam("photoId", "Photo ID")],
        responses: stdResponses("Cover photo updated"),
      },
    },
    "/api/uploads/import-photo-url": {
      post: {
        tags: ["Uploads"],
        summary: "Import a remote photo URL into GCS and attach to a property",
        security: bearerSecurity,
        responses: stdResponses("Remote photo imported"),
      },
    },

    // ── ADS ──────────────────────────────────────────────────────────────────
    "/api/ads/serve": {
      get: {
        tags: ["Ads"],
        summary: "Serve eligible active banner ads for a placement slot",
        parameters: [
          {
            name: "placement",
            in: "query",
            required: true,
            schema: { type: "string", enum: ["HOME_HERO", "SEARCH_TOP", "LISTING_SIDEBAR"] },
          },
        ],
        responses: stdResponses("Eligible ad campaigns", false),
      },
    },
    "/api/ads/{id}/click": {
      post: {
        tags: ["Ads"],
        summary: "Record an ad campaign click",
        parameters: [idParam("id", "Campaign ID")],
        responses: stdResponses("Click recorded", false),
      },
    },
    "/api/ads/my-campaigns": {
      get: {
        tags: ["Ads"],
        summary: "List authenticated advertiser's banner ad campaigns",
        security: bearerSecurity,
        responses: stdResponses("User ad campaigns"),
      },
    },
    "/api/ads/my-campaigns/{id}": {
      patch: {
        tags: ["Ads"],
        summary: "Update a user's ad campaign creative/target",
        security: bearerSecurity,
        parameters: [idParam("id", "Campaign ID")],
        responses: stdResponses("Campaign updated"),
      },
      delete: {
        tags: ["Ads"],
        summary: "Delete a user's ad campaign",
        security: bearerSecurity,
        parameters: [idParam("id", "Campaign ID")],
        responses: stdResponses("Campaign deleted"),
      },
    },
    "/api/ads/my-campaigns/{id}/cancel": {
      post: {
        tags: ["Ads"],
        summary: "Cancel a running or scheduled ad campaign",
        security: bearerSecurity,
        parameters: [idParam("id", "Campaign ID")],
        responses: stdResponses("Campaign cancelled"),
      },
    },

    // ── AI ASSISTANT ─────────────────────────────────────────────────────────
    "/api/ai/chat/stream": {
      post: {
        tags: ["AI Assistant"],
        summary: "Stream a Vertex AI RAG chat response (SSE)",
        security: bearerSecurity,
        requestBody: jsonBody({
          type: "object",
          required: ["message"],
          properties: {
            message: { type: "string", example: "How do cancellation policies work?" },
            conversationId: { type: "string" },
          },
        }),
        responses: stdResponses("SSE chat stream"),
      },
    },
    "/api/ai/chat/confirm": {
      post: {
        tags: ["AI Assistant"],
        summary: "Confirm a tool/action proposed by the AI assistant",
        security: bearerSecurity,
        responses: stdResponses("Action confirmed"),
      },
    },

    // ── ADMIN ────────────────────────────────────────────────────────────────
    "/api/admin/pricing": {
      get: {
        tags: ["Admin"],
        summary: "Get admin platform pricing configuration",
        security: bearerSecurity,
        responses: stdResponses("Platform pricing"),
      },
      patch: {
        tags: ["Admin"],
        summary: "Update platform service fees, membership pricing & ad rates",
        security: bearerSecurity,
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: stdResponses("Platform pricing updated"),
      },
    },
    "/api/admin/cancellation-policies": {
      get: {
        tags: ["Admin"],
        summary: "Get admin cancellation policy terms",
        security: bearerSecurity,
        responses: stdResponses("Cancellation policy terms"),
      },
      patch: {
        tags: ["Admin"],
        summary: "Update Flexible / Moderate / Strict cancellation terms",
        security: bearerSecurity,
        requestBody: jsonBody({ type: "object", additionalProperties: true }),
        responses: stdResponses("Cancellation policy terms updated"),
      },
    },
    "/api/admin/ads/pending": {
      get: {
        tags: ["Admin"],
        summary: "List paid ad campaigns awaiting moderation",
        security: bearerSecurity,
        responses: stdResponses("Pending ad campaigns"),
      },
    },
    "/api/admin/ads/{id}/moderate": {
      patch: {
        tags: ["Admin"],
        summary: "Approve or reject a pending paid ad campaign",
        security: bearerSecurity,
        parameters: [idParam("id", "Campaign ID")],
        requestBody: jsonBody({
          type: "object",
          required: ["decision"],
          properties: { decision: { type: "string", enum: ["APPROVE", "REJECT"] } },
        }),
        responses: stdResponses("Ad moderated"),
      },
    },
    "/api/admin/knowledge-docs": {
      get: {
        tags: ["Admin"],
        summary: "List indexed pgvector AI RAG knowledge documents",
        security: bearerSecurity,
        responses: stdResponses("Knowledge documents"),
      },
      post: {
        tags: ["Admin"],
        summary: "Embed via Vertex AI and save a RAG knowledge document",
        security: bearerSecurity,
        requestBody: jsonBody({
          type: "object",
          required: ["category", "title", "content"],
          properties: {
            category: {
              type: "string",
              enum: ["HOST_GUIDE", "GUEST_FAQ", "POLICIES", "VERIFICATION", "BILLING_ADS"],
            },
            title: { type: "string" },
            content: { type: "string" },
          },
        }),
        responses: stdResponses("Knowledge document embedded & saved"),
      },
    },
    "/api/admin/knowledge-docs/{id}": {
      delete: {
        tags: ["Admin"],
        summary: "Delete a RAG knowledge document",
        security: bearerSecurity,
        parameters: [idParam("id", "Document ID")],
        responses: stdResponses("Knowledge document deleted"),
      },
    },
    "/api/admin/user-discounts": {
      get: {
        tags: ["Admin"],
        summary: "List individual user fee discounts",
        security: bearerSecurity,
        responses: stdResponses("User fee discounts"),
      },
      put: {
        tags: ["Admin"],
        summary: "Create or update an individual user fee discount",
        security: bearerSecurity,
        responses: stdResponses("User fee discount saved"),
      },
    },
    "/api/admin/user-discounts/{id}": {
      delete: {
        tags: ["Admin"],
        summary: "Remove an individual user fee discount",
        security: bearerSecurity,
        parameters: [idParam("id", "Discount ID")],
        responses: stdResponses("User fee discount removed"),
      },
    },
    "/api/admin/user-groups": {
      get: {
        tags: ["Admin"],
        summary: "List user discount groups & members",
        security: bearerSecurity,
        responses: stdResponses("User groups"),
      },
      post: {
        tags: ["Admin"],
        summary: "Create a user discount group",
        security: bearerSecurity,
        responses: stdResponses("User group created"),
      },
    },
    "/api/admin/user-groups/{id}": {
      patch: {
        tags: ["Admin"],
        summary: "Update a user discount group",
        security: bearerSecurity,
        parameters: [idParam("id", "Group ID")],
        responses: stdResponses("User group updated"),
      },
      delete: {
        tags: ["Admin"],
        summary: "Delete a user discount group",
        security: bearerSecurity,
        parameters: [idParam("id", "Group ID")],
        responses: stdResponses("User group deleted"),
      },
    },
    "/api/admin/user-groups/{id}/members": {
      post: {
        tags: ["Admin"],
        summary: "Add member emails to a user discount group",
        security: bearerSecurity,
        parameters: [idParam("id", "Group ID")],
        responses: stdResponses("Members added"),
      },
    },
    "/api/admin/user-groups/{id}/members/{memberId}": {
      delete: {
        tags: ["Admin"],
        summary: "Remove a member from a user discount group",
        security: bearerSecurity,
        parameters: [idParam("id", "Group ID"), idParam("memberId", "Member ID")],
        responses: stdResponses("Member removed"),
      },
    },
    "/api/admin/system-messages": {
      get: {
        tags: ["Admin"],
        summary: "List all system banner messages",
        security: bearerSecurity,
        responses: stdResponses("System messages"),
      },
      post: {
        tags: ["Admin"],
        summary: "Create a system banner message",
        security: bearerSecurity,
        requestBody: jsonBody({ $ref: "#/components/schemas/SystemMessageInput" }),
        responses: stdResponses("System message created"),
      },
    },
    "/api/admin/system-messages/{id}": {
      patch: {
        tags: ["Admin"],
        summary: "Update a system banner message",
        security: bearerSecurity,
        parameters: [idParam("id", "System Message ID")],
        requestBody: jsonBody({ $ref: "#/components/schemas/SystemMessageInput" }),
        responses: stdResponses("System message updated"),
      },
      delete: {
        tags: ["Admin"],
        summary: "Delete a system banner message",
        security: bearerSecurity,
        parameters: [idParam("id", "System Message ID")],
        responses: stdResponses("System message deleted"),
      },
    },

    // ── WEBHOOKS ─────────────────────────────────────────────────────────────
    "/api/webhooks/stripe": {
      post: {
        tags: ["Webhooks"],
        summary: "Stripe webhook receiver (requires valid Stripe-Signature header & raw body)",
        parameters: [
          {
            name: "stripe-signature",
            in: "header",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: stdResponses("Webhook acknowledged", false),
      },
    },
  },
};
