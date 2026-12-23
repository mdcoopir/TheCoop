import "./helpers/setup-env.js";
import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { getAuth } from "firebase-admin/auth";
import { createApp } from "../src/app.js";
import { db } from "../src/db/index.js";
import { stripe } from "../src/lib/stripe.js";
import { mediaBucket } from "../src/lib/storage.js";
import { startTestServer, type TestServer } from "./helpers/http.js";
import { chainQuery, makeTestUser } from "./helpers/drizzle-mock.js";

describe("API HTTP route integration", () => {
  let server: TestServer;

  before(async () => {
    server = await startTestServer(createApp());
  });

  after(async () => {
    await server.close();
  });

  it("GET /health returns 200 ok with service metadata", async () => {
    const res = await fetch(`${server.baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.status, "ok");
    assert.equal(body.service, "coop-api");
    assert.ok(typeof body.timestamp === "string");
  });

  it("rejects unauthenticated requests to protected routes with 401", async () => {
    const res = await fetch(`${server.baseUrl}/api/admin/pricing`);
    assert.equal(res.status, 401);
  });

  it("rejects non-ADMIN users on /api/admin/* with 403", async () => {
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "guest-uid",
      email: "guest@example.com",
      email_verified: true,
    }) as any);
    const selectMock = mock.method(db, "select", () =>
      chainQuery([makeTestUser({ role: "GUEST" })])
    );

    try {
      const res = await fetch(`${server.baseUrl}/api/admin/pricing`, {
        headers: { Authorization: "Bearer valid-guest-token" },
      });
      assert.equal(res.status, 403);
      const body = (await res.json()) as any;
      assert.match(body.error, /insufficient role/i);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
    }
  });

  it("enforces email+phone verification and date-range validation on POST /api/bookings", async () => {
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "u-1",
      email: "guest@example.com",
      email_verified: true,
    }) as any);

    // 1. Unverified phone -> 403
    let currentUser = makeTestUser({ phoneVerifiedAt: null });
    const selectMock = mock.method(db, "select", () => chainQuery([currentUser]));

    try {
      const unverifiedRes = await fetch(`${server.baseUrl}/api/bookings`, {
        method: "POST",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          propertyId: "11111111-1111-4111-8111-111111111111",
          checkIn: "2027-07-10",
          checkOut: "2027-07-12",
          guestCount: 2,
        }),
      });
      assert.equal(unverifiedRes.status, 403);

      // 2. Verified user, checkOut before checkIn -> 400
      currentUser = makeTestUser();
      const badDatesRes = await fetch(`${server.baseUrl}/api/bookings`, {
        method: "POST",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          propertyId: "11111111-1111-4111-8111-111111111111",
          checkIn: "2027-07-12",
          checkOut: "2027-07-10",
          guestCount: 2,
        }),
      });
      assert.equal(badDatesRes.status, 400);
      const body = (await badDatesRes.json()) as any;
      assert.equal(body.error, "Validation failed");
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
    }
  });

  it("blocks AI chat session IDOR by returning 404 JSON before SSE starts", async () => {
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "user-a",
      email: "a@example.com",
      email_verified: true,
    }) as any);

    let selectCount = 0;
    const selectMock = mock.method(db, "select", () => {
      selectCount += 1;
      // 1st select: requireAuth loads DB user (Guest Plus active so AI access passes and IDOR 404 is tested)
      if (selectCount === 1) {
        return chainQuery([
          makeTestUser({
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            tier: "PREMIUM",
            guestPlusExpiresAt: new Date("2028-01-01T00:00:00Z"),
          }),
        ]);
      }
      // 2nd select: session ownership lookup returns empty (session belongs to another user)
      return chainQuery([]);
    });

    try {
      const res = await fetch(`${server.baseUrl}/api/ai/chat/stream`, {
        method: "POST",
        headers: {
          Authorization: "Bearer user-a-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          message: "Show me someone else's session",
        }),
      });

      assert.equal(res.status, 404);
      assert.match(res.headers.get("content-type") ?? "", /application\/json/);
      const body = (await res.json()) as any;
      assert.equal(body.error, "AI chat session not found");
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
    }
  });

  it("validates Stripe webhook signature and preserves raw Buffer body", async () => {
    // 1. Missing stripe-signature header -> 400
    const missingSigRes = await fetch(`${server.baseUrl}/api/webhooks/stripe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "evt_1" }),
    });
    assert.equal(missingSigRes.status, 400);

    // 2. Valid signature -> receives Buffer (not parsed JSON) and confirms booking
    let receivedRawBuffer = false;
    const constructMock = mock.method(
      stripe.webhooks,
      "constructEvent",
      (payload: any) => {
        receivedRawBuffer = Buffer.isBuffer(payload);
        return {
          id: "evt_booking_ok",
          type: "payment_intent.succeeded",
          data: {
            object: {
              id: "pi_confirmed_1",
              metadata: {
                type: "BOOKING",
                bookingId: "77777777-7777-4777-8777-777777777777",
              },
            },
          },
        } as any;
      }
    );

    let updatedCalendarNotes = false;
    const txMock = mock.method(db, "transaction", async (cb: any) => {
      let updateIdx = 0;
      const tx = {
        update: () => {
          updateIdx += 1;
          if (updateIdx === 2) updatedCalendarNotes = true;
          return chainQuery([{ id: "77777777-7777-4777-8777-777777777777" }]);
        },
      };
      return await cb(tx);
    });

    try {
      const okRes = await fetch(`${server.baseUrl}/api/webhooks/stripe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": "t=123,v1=mock",
        },
        body: JSON.stringify({ id: "evt_booking_ok" }),
      });

      assert.equal(okRes.status, 200);
      assert.equal(receivedRawBuffer, true);
      assert.equal(updatedCalendarNotes, true);
    } finally {
      constructMock.mock.restore();
      txMock.mock.restore();
    }
  });

  it("DELETE /api/uploads/property-photos strips bucket prefix before deleting GCS object", async () => {
    const propertyId = "88888888-8888-4888-8888-888888888888";
    const photoId = "99999999-9999-4999-8999-999999999999";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);

    let selectCount = 0;
    const selectMock = mock.method(db, "select", () => {
      selectCount += 1;
      if (selectCount === 1) {
        return chainQuery([makeTestUser({ role: "HOST" })]);
      }
      return chainQuery([{ id: propertyId }]);
    });

    const deleteDbMock = mock.method(db, "delete", () =>
      chainQuery([
        {
          id: photoId,
          storageUrl:
            "https://storage.googleapis.com/coop-media-vmp-test-517517/properties/88888888-8888-4888-8888-888888888888/pic.webp",
        },
      ])
    );

    const deletedPaths: string[] = [];
    const fileMock = mock.method(mediaBucket, "file", (objectPath: string) => {
      return {
        delete: async () => {
          deletedPaths.push(objectPath);
          return [{}];
        },
      } as any;
    });

    try {
      const res = await fetch(
        `${server.baseUrl}/api/uploads/property-photos/${propertyId}/${photoId}`,
        {
          method: "DELETE",
          headers: { Authorization: "Bearer host-token" },
        }
      );

      assert.equal(res.status, 200);
      assert.deepEqual(deletedPaths, [
        "properties/88888888-8888-4888-8888-888888888888/pic.webp",
      ]);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      deleteDbMock.mock.restore();
      fileMock.mock.restore();
    }
  });

  it("GET /api/properties/search/stream emits VMP first and streams partner updates via SSE", async () => {
    const { env } = await import("../src/config/env.js");
    const prevVrbo = env.VRBO_PROVIDER_MODE;
    const prevAirbnb = env.AIRBNB_PROVIDER_MODE;
    (env as any).VRBO_PROVIDER_MODE = "mock";
    (env as any).AIRBNB_PROVIDER_MODE = "mock";

    const selectMock = mock.method(db, "select", () => {
      const builder = chainQuery([
        {
          id: "vmp-stream-1",
          title: "[Demo] Red Rock Desert Retreat",
          propertyType: "entire_home",
          addressLine1: "101 Demo Red Rock Way",
          city: "Sedona",
          stateProvince: "AZ",
          postalCode: "86336",
          countryCode: "US",
          maxGuests: 6,
          bedrooms: 3,
          beds: 4,
          bathrooms: "2.5",
          baseNightlyRateCents: 28500,
          cleaningFeeCents: 9500,
          amenities: ["wifi", "pool"],
          distanceMiles: null,
          coverPhotoUrl: "https://img.test/vmp.jpg",
          featuredUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      ]);
      builder.offset = () => builder;
      return builder;
    });

    try {
      const res = await fetch(
        `${server.baseUrl}/api/properties/search/stream?city=Sedona,%20AZ`
      );
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);

      const rawText = await res.text();
      const events = rawText
        .split("\n\n")
        .filter((chunk) => chunk.trim().length > 0)
        .map((chunk) => {
          const eventLine = chunk.split("\n").find((l) => l.startsWith("event: "));
          const dataLine = chunk.split("\n").find((l) => l.startsWith("data: "));
          return {
            event: eventLine?.slice("event: ".length),
            data: dataLine ? JSON.parse(dataLine.slice("data: ".length)) : null,
          };
        });

      const resultEvents = events.filter((e) => e.event === "results");
      assert.equal(resultEvents.length, 3); // 1: VMP only, 2: +first partner, 3: +second partner

      // First chunk has VMP immediately with both partners still pending
      assert.deepEqual(
        resultEvents[0]!.data.results.map((r: any) => r.source),
        ["VMP"]
      );
      assert.equal(resultEvents[0]!.data.results[0].isFeatured, true);
      assert.deepEqual(resultEvents[0]!.data.pendingSources, ["VRBO", "AIRBNB"]);

      // Final chunk has VMP -> VRBO -> AIRBNB deduplicated with 0 pending
      assert.deepEqual(
        resultEvents[2]!.data.results.map((r: any) => r.source),
        ["VMP", "VRBO", "AIRBNB"]
      );
      assert.deepEqual(resultEvents[2]!.data.pendingSources, []);
      assert.equal(events[events.length - 1]?.event, "done");
    } finally {
      selectMock.mock.restore();
      (env as any).VRBO_PROVIDER_MODE = prevVrbo;
      (env as any).AIRBNB_PROVIDER_MODE = prevAirbnb;
    }
  });

  it("resolveAdTargetUrl rewrites localhost internal promos to FRONTEND_URL while keeping external ads", async () => {
    const { resolveAdTargetUrl } = await import("../src/routes/ads.routes.js");
    assert.equal(
      resolveAdTargetUrl(
        "http://localhost:3000/search?city=Flagstaff",
        "INTERNAL_PROMO",
        "https://coop-web-1030984608933.us-west4.run.app"
      ),
      "https://coop-web-1030984608933.us-west4.run.app/search?city=Flagstaff"
    );
    assert.equal(
      resolveAdTargetUrl(
        "/search?city=Sedona",
        "INTERNAL_PROMO",
        "https://coop-web-1030984608933.us-west4.run.app"
      ),
      "https://coop-web-1030984608933.us-west4.run.app/search?city=Sedona"
    );
    assert.equal(
      resolveAdTargetUrl(
        "https://partner-advertiser.example/promo",
        "USER_PAID",
        "https://coop-web-1030984608933.us-west4.run.app"
      ),
      "https://partner-advertiser.example/promo"
    );
  });

  it("GET /api/ads/serve?placement=SEARCH_TOP&limit=5 returns multiple ads with resolved URLs", async () => {
    const selectMock = mock.method(db, "select", () =>
      chainQuery([
        {
          id: "aaaaaaaa-1111-4111-8111-111111111111",
          placement: "SEARCH_TOP",
          sourceType: "INTERNAL_PROMO",
          title: "[Demo] Mountain Cabin Getaways",
          imageUrl: "https://img.test/ad1.jpg",
          targetUrl: "http://localhost:3000/search?city=Flagstaff",
        },
        {
          id: "bbbbbbbb-2222-4222-8222-222222222222",
          placement: "SEARCH_TOP",
          sourceType: "INTERNAL_PROMO",
          title: "[Demo] Red Rock Stargazing Escapes",
          imageUrl: "https://img.test/ad2.jpg",
          targetUrl: "/search?city=Sedona,%20AZ",
        },
      ])
    );
    const updateMock = mock.method(db, "update", () => chainQuery([]));

    try {
      const res = await fetch(
        `${server.baseUrl}/api/ads/serve?placement=SEARCH_TOP&limit=5`
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.campaigns.length, 2);
      assert.equal(body.campaigns[0].targetUrl, "https://thecoop.test/search?city=Flagstaff");
      assert.equal(body.campaigns[1].targetUrl, "https://thecoop.test/search?city=Sedona,%20AZ");
    } finally {
      selectMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("POST /api/checkout/featured-property starts a $30/mo Stripe subscription for the property owner", async () => {
    const hostId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const propertyId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-featured-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx === 1) {
        return chainQuery([
          makeTestUser({
            id: hostId,
            role: "HOST",
            stripeCustomerId: "cus_test_featured",
          }),
        ]);
      }
      if (selectIdx === 2) {
        return chainQuery([
          {
            id: propertyId,
            hostId,
            title: "Red Rock Retreat",
            status: "ACTIVE",
            featuredUntil: null,
          },
        ]);
      }
      return chainQuery([{ featuredPropertyMonthlyPriceCents: 3000 }]);
    });

    let capturedSessionArgs: any = null;
    const sessionMock = mock.method(
      stripe.checkout.sessions,
      "create",
      async (args: any) => {
        capturedSessionArgs = args;
        return {
          id: "cs_featured_123",
          url: "https://checkout.stripe.com/c/pay/cs_featured_123",
        } as any;
      }
    );

    try {
      const res = await fetch(`${server.baseUrl}/api/checkout/featured-property`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ propertyId }),
      });

      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.checkoutUrl, "https://checkout.stripe.com/c/pay/cs_featured_123");
      assert.equal(body.monthlyPriceCents, 3000);
      assert.equal(capturedSessionArgs.mode, "subscription");
      assert.equal(capturedSessionArgs.line_items[0].price_data.unit_amount, 3000);
      assert.equal(
        capturedSessionArgs.line_items[0].price_data.recurring.interval,
        "month"
      );
      assert.equal(capturedSessionArgs.metadata.type, "FEATURED_PROPERTY");
      assert.equal(capturedSessionArgs.metadata.propertyId, propertyId);
      assert.equal(
        capturedSessionArgs.subscription_data.metadata.type,
        "FEATURED_PROPERTY"
      );
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      sessionMock.mock.restore();
    }
  });

  it("Stripe webhook checkout.session.completed activates FEATURED_PROPERTY placement", async () => {
    const propertyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const periodEndSeconds = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;

    const constructMock = mock.method(
      stripe.webhooks,
      "constructEvent",
      () =>
        ({
          id: "evt_featured_ok",
          type: "checkout.session.completed",
          data: {
            object: {
              id: "cs_featured_ok",
              mode: "subscription",
              subscription: "sub_featured_123",
              metadata: {
                type: "FEATURED_PROPERTY",
                propertyId,
              },
            },
          },
        }) as any
    );

    const subRetrieveMock = mock.method(
      stripe.subscriptions,
      "retrieve",
      async () =>
        ({
          id: "sub_featured_123",
          status: "active",
          items: {
            data: [{ current_period_end: periodEndSeconds }],
          },
          metadata: {
            type: "FEATURED_PROPERTY",
            propertyId,
          },
        }) as any
    );

    let updatedValues: any = null;
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([]);
      builder.set = (vals: any) => {
        updatedValues = vals;
        return builder;
      };
      return builder;
    });

    try {
      const res = await fetch(`${server.baseUrl}/api/webhooks/stripe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": "t=123,v1=mock",
        },
        body: JSON.stringify({ id: "evt_featured_ok" }),
      });

      assert.equal(res.status, 200);
      assert.equal(updatedValues.featuredSubscriptionId, "sub_featured_123");
      assert.equal(
        updatedValues.featuredUntil.getTime(),
        periodEndSeconds * 1000
      );
    } finally {
      constructMock.mock.restore();
      subRetrieveMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("GET /api/experiences, /suggest, and /recommendations serve national catalog & suggestions", async () => {
    const catalogRes = await fetch(`${server.baseUrl}/api/experiences`);
    assert.equal(catalogRes.status, 200);
    const catalogBody = (await catalogRes.json()) as any;
    assert.equal(catalogBody.maxSelections, 7);
    assert.ok(catalogBody.experiences.length >= 25);

    const suggestRes = await fetch(
      `${server.baseUrl}/api/experiences/suggest?city=Sedona&state=AZ&propertyType=villa`
    );
    assert.equal(suggestRes.status, 200);
    const suggestBody = (await suggestRes.json()) as any;
    assert.equal(suggestBody.suggestions.length, 7);
    assert.ok(suggestBody.suggestions.some((s: any) => s.slug === "canyon-red-rocks"));

    const recRes = await fetch(
      `${server.baseUrl}/api/experiences/recommendations?age=68&city=Boston&state=MA`
    );
    assert.equal(recRes.status, 200);
    const recBody = (await recRes.json()) as any;
    assert.equal(recBody.experiences.length, 7);
    assert.equal(recBody.source, "AGE_AND_LOCATION");
  });

  it("PATCH /api/users/me enforces max 7 vacation experiences and saves age + preferences", async () => {
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "pref-user-uid",
      email: "pref@example.com",
      email_verified: true,
    }) as any);

    const testUser = makeTestUser({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      city: "Denver",
      stateProvince: "CO",
    });
    const selectMock = mock.method(db, "select", () => chainQuery([testUser]));
    const updateMock = mock.method(db, "update", () =>
      chainQuery([
        {
          ...testUser,
          age: 34,
          vacationExperiences: ["mountain-cabins", "ski-snowboard"],
        },
      ])
    );

    try {
      // More than 7 experiences -> 400
      const tooManyRes = await fetch(`${server.baseUrl}/api/users/me`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          vacationExperiences: [
            "beachfront-coastal",
            "mountain-cabins",
            "ski-snowboard",
            "national-parks",
            "desert-stargazing",
            "lakefront-boating",
            "wine-country",
            "golf-resorts",
          ],
        }),
      });
      assert.equal(tooManyRes.status, 400);

      // Valid age + <=7 experiences -> 200 with resolved effectiveVacationExperiences
      const okRes = await fetch(`${server.baseUrl}/api/users/me`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          age: 34,
          vacationExperiences: ["mountain-cabins", "ski-snowboard"],
        }),
      });
      assert.equal(okRes.status, 200);
      const body = (await okRes.json()) as any;
      assert.equal(body.user.age, 34);
      assert.deepEqual(body.user.effectiveVacationExperiences.slugs, [
        "mountain-cabins",
        "ski-snowboard",
      ]);
      assert.equal(body.user.effectiveVacationExperiences.isCustomized, true);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("PATCH /api/properties/:id/experiences enforces max 7 experiences", async () => {
    const propertyId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-exp-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);
    const selectMock = mock.method(db, "select", () =>
      chainQuery([makeTestUser({ role: "HOST" })])
    );
    const updateMock = mock.method(db, "update", () =>
      chainQuery([
        {
          id: propertyId,
          vacationExperiences: ["canyon-red-rocks", "desert-stargazing"],
        },
      ])
    );

    try {
      const badRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/experiences`,
        {
          method: "PATCH",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            vacationExperiences: [
              "beachfront-coastal",
              "mountain-cabins",
              "ski-snowboard",
              "national-parks",
              "desert-stargazing",
              "lakefront-boating",
              "wine-country",
              "golf-resorts",
            ],
          }),
        }
      );
      assert.equal(badRes.status, 400);

      const okRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/experiences`,
        {
          method: "PATCH",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            vacationExperiences: ["canyon-red-rocks", "desert-stargazing"],
          }),
        }
      );
      assert.equal(okRes.status, 200);
      const body = (await okRes.json()) as any;
      assert.deepEqual(body.property.vacationExperiences, [
        "canyon-red-rocks",
        "desert-stargazing",
      ]);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("POST /api/checkout/booking auto-configures a fake test payout account in test mode and blocks in production", async () => {
    const { env } = await import("../src/config/env.js");
    const prevAppEnv = env.APP_ENV;
    const guestId = "11111111-1111-4111-8111-111111111111";
    const hostId = "22222222-2222-4222-8222-222222222222";
    const bookingId = "33333333-3333-4333-8333-333333333333";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "guest-checkout-uid",
      email: "guest@example.com",
      email_verified: true,
    }) as any);

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx % 2 === 1) {
        return chainQuery([makeTestUser({ id: guestId, role: "GUEST" })]);
      }
      return chainQuery([
        {
          booking: {
            id: bookingId,
            status: "PENDING_PAYMENT",
            totalAmountCents: 98500,
          },
          propertyTitle: "[Demo] Oceanfront Palm Villa",
          hostId,
          hostConnectId: null,
        },
      ]);
    });

    const updatedPayloads: any[] = [];
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([]);
      builder.set = (vals: any) => {
        updatedPayloads.push(vals);
        return builder;
      };
      return builder;
    });

    const piMock = mock.method(
      stripe.paymentIntents,
      "create",
      async () =>
        ({
          id: "pi_test_demo_123",
          client_secret: "pi_test_demo_123_secret_abc",
        }) as any
    );

    try {
      // 1. In test mode, missing hostConnectId is auto-configured with acct_test_fake_...
      (env as any).APP_ENV = "test";
      const testRes = await fetch(`${server.baseUrl}/api/checkout/booking`, {
        method: "POST",
        headers: {
          Authorization: "Bearer guest-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ bookingId }),
      });
      assert.equal(testRes.status, 200);
      const testBody = (await testRes.json()) as any;
      assert.equal(testBody.clientSecret, "pi_test_demo_123_secret_abc");
      assert.match(updatedPayloads[0].stripeConnectAccountId, /^acct_test_fake_/);

      // 2. In production mode, missing hostConnectId is still rejected with 400
      (env as any).APP_ENV = "production";
      const prodRes = await fetch(`${server.baseUrl}/api/checkout/booking`, {
        method: "POST",
        headers: {
          Authorization: "Bearer guest-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ bookingId }),
      });
      assert.equal(prodRes.status, 400);
      const prodBody = (await prodRes.json()) as any;
      assert.equal(prodBody.error, "Host payout account is not configured");
    } finally {
      (env as any).APP_ENV = prevAppEnv;
      verifyMock.mock.restore();
      selectMock.mock.restore();
      updateMock.mock.restore();
      piMock.mock.restore();
    }
  });

  it("POST /api/bookings/:id/cancel-pending cancels Stripe PaymentIntent and releases calendar dates", async () => {
    const guestId = "11111111-1111-4111-8111-111111111111";
    const bookingId = "44444444-4444-4444-8444-444444444444";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "guest-cancel-uid",
      email: "guest@example.com",
      email_verified: true,
    }) as any);

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx % 2 === 1) {
        return chainQuery([makeTestUser({ id: guestId, role: "GUEST" })]);
      }
      return chainQuery([
        {
          id: bookingId,
          status: "PENDING_PAYMENT",
          stripePaymentIntentId: "pi_pending_cancel_1",
        },
      ]);
    });

    let piStatus = "requires_payment_method";
    const retrieveMock = mock.method(
      stripe.paymentIntents,
      "retrieve",
      async () => ({ id: "pi_pending_cancel_1", status: piStatus }) as any
    );
    const cancelMock = mock.method(
      stripe.paymentIntents,
      "cancel",
      async () => ({ id: "pi_pending_cancel_1", status: "canceled" }) as any
    );

    let updatedBookingStatus: string | null = null;
    let deletedCalendarHold = false;
    const txMock = mock.method(db, "transaction", async (cb: any) => {
      const tx = {
        update: () => {
          const builder = chainQuery([{ id: bookingId }]);
          builder.set = (vals: any) => {
            updatedBookingStatus = vals.status;
            return builder;
          };
          return builder;
        },
        delete: () => {
          deletedCalendarHold = true;
          return chainQuery([]);
        },
      };
      return await cb(tx);
    });

    try {
      const res = await fetch(
        `${server.baseUrl}/api/bookings/${bookingId}/cancel-pending`,
        {
          method: "POST",
          headers: { Authorization: "Bearer guest-token" },
        }
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.deepEqual(body, {
        bookingId,
        status: "CANCELLED",
        datesReleased: true,
      });
      assert.equal(cancelMock.mock.callCount(), 1);
      assert.equal(updatedBookingStatus, "CANCELLED");
      assert.equal(deletedCalendarHold, true);

      // Already succeeded PaymentIntent -> 409 Conflict
      piStatus = "succeeded";
      const conflictRes = await fetch(
        `${server.baseUrl}/api/bookings/${bookingId}/cancel-pending`,
        {
          method: "POST",
          headers: { Authorization: "Bearer guest-token" },
        }
      );
      assert.equal(conflictRes.status, 409);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      retrieveMock.mock.restore();
      cancelMock.mock.restore();
      txMock.mock.restore();
    }
  });

  it("POST /api/bookings/:id/confirm-payment verifies Stripe PaymentIntent and promotes booking to CONFIRMED", async () => {
    const guestId = "11111111-1111-4111-8111-111111111111";
    const bookingId = "55555555-5555-4555-8555-555555555555";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "guest-confirm-uid",
      email: "guest@example.com",
      email_verified: true,
    }) as any);

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx % 2 === 1) {
        return chainQuery([makeTestUser({ id: guestId, role: "GUEST" })]);
      }
      return chainQuery([
        {
          id: bookingId,
          status: "PENDING_PAYMENT",
          stripePaymentIntentId: "pi_paid_ok_1",
        },
      ]);
    });

    let piStatus = "requires_payment_method";
    const retrieveMock = mock.method(
      stripe.paymentIntents,
      "retrieve",
      async () => ({ id: "pi_paid_ok_1", status: piStatus }) as any
    );

    let updatedStatus: string | null = null;
    let updatedPayoutStatus: string | null = null;
    const txMock = mock.method(db, "transaction", async (cb: any) => {
      let updateIdx = 0;
      const tx = {
        update: () => {
          updateIdx += 1;
          const builder = chainQuery([{ id: bookingId }]);
          builder.set = (vals: any) => {
            if (updateIdx === 1) {
              updatedStatus = vals.status;
              updatedPayoutStatus = vals.payoutStatus;
            }
            return builder;
          };
          return builder;
        },
      };
      return await cb(tx);
    });

    try {
      // 1. Not paid yet -> stays PENDING_PAYMENT
      const unpaidRes = await fetch(
        `${server.baseUrl}/api/bookings/${bookingId}/confirm-payment`,
        {
          method: "POST",
          headers: { Authorization: "Bearer guest-token" },
        }
      );
      assert.equal(unpaidRes.status, 200);
      const unpaidBody = (await unpaidRes.json()) as any;
      assert.deepEqual(unpaidBody, {
        bookingId,
        status: "PENDING_PAYMENT",
        confirmed: false,
      });

      // 2. Stripe reports succeeded -> promoted to CONFIRMED + HELD
      piStatus = "succeeded";
      const paidRes = await fetch(
        `${server.baseUrl}/api/bookings/${bookingId}/confirm-payment`,
        {
          method: "POST",
          headers: { Authorization: "Bearer guest-token" },
        }
      );
      assert.equal(paidRes.status, 200);
      const paidBody = (await paidRes.json()) as any;
      assert.deepEqual(paidBody, {
        bookingId,
        status: "CONFIRMED",
        confirmed: true,
      });
      assert.equal(updatedStatus, "CONFIRMED");
      assert.equal(updatedPayoutStatus, "HELD");
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      retrieveMock.mock.restore();
      txMock.mock.restore();
    }
  });

  it("POST /api/bookings blocks reservation with 409 if connected Airbnb iCal overlaps requested dates", async () => {
    const propertyId = "66666666-6666-4666-8666-666666666666";
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "guest-ical-uid",
      email: "guest@example.com",
      email_verified: true,
    }) as any);

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx === 1) {
        return chainQuery([makeTestUser({ role: "GUEST" })]);
      }
      return chainQuery([
        {
          id: propertyId,
          status: "ACTIVE",
          airbnbIcalUrl: "https://www.airbnb.com/calendar/ical/99999.ics",
          vrboIcalUrl: null,
        },
      ]);
    });

    const originalFetch = globalThis.fetch;
    const fetchMock = mock.method(globalThis, "fetch", async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes("airbnb.com")) {
        return new Response(
          "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20271010\r\nDTEND;VALUE=DATE:20271015\r\nSUMMARY:Reserved\r\nEND:VEVENT\r\nEND:VCALENDAR",
          { status: 200 }
        );
      }
      return originalFetch(input, init);
    });
    const deleteMock = mock.method(db, "delete", () => chainQuery([]));
    const insertMock = mock.method(db, "insert", () => chainQuery([]));

    try {
      // Call server via native http request (or fetch since mock checks airbnb.com)
      const res = await fetch(`${server.baseUrl}/api/bookings`, {
        method: "POST",
        headers: {
          Authorization: "Bearer guest-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          propertyId,
          checkIn: "2027-10-12",
          checkOut: "2027-10-14",
          guestCount: 2,
        }),
      });
      assert.equal(res.status, 409);
      const body = (await res.json()) as any;
      assert.match(body.error, /Airbnb/i);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      fetchMock.mock.restore();
      deleteMock.mock.restore();
      insertMock.mock.restore();
    }
  });

  it("GET /api/properties/:id/calendar.ics exports valid iCal for valid token and rejects wrong token", async () => {
    const propertyId = "77777777-7777-4777-8777-777777777777";
    const validToken = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4";

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx === 1 || selectIdx === 2) {
        if (selectIdx === 1) {
          return chainQuery([
            {
              id: propertyId,
              title: "Sedona Desert Home",
              icalExportToken: validToken,
            },
          ]);
        }
        return chainQuery([
          {
            id: "blk-1",
            blockedDates: "[2027-11-10,2027-11-13)",
            reason: "BOOKED",
            externalSource: null,
          },
        ]);
      }
      return chainQuery([
        {
          id: propertyId,
          title: "Sedona Desert Home",
          icalExportToken: validToken,
        },
      ]);
    });

    try {
      const okRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/calendar.ics?token=${validToken}`
      );
      assert.equal(okRes.status, 200);
      assert.match(okRes.headers.get("content-type") ?? "", /text\/calendar/);
      const icsText = await okRes.text();
      assert.match(icsText, /BEGIN:VCALENDAR/);
      assert.match(icsText, /DTSTART;VALUE=DATE:20271110/);

      const badRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/calendar.ics?token=wrongtoken1234567890wrongtoken12`
      );
      assert.equal(badRes.status, 403);
    } finally {
      selectMock.mock.restore();
    }
  });

  it("POST /api/properties/:id/calendar-sync/mock-booking works in test mode and returns 403 in production", async () => {
    const { env } = await import("../src/config/env.js");
    const prevAppEnv = env.APP_ENV;
    const propertyId = "88888888-8888-4888-8888-888888888888";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "admin-mock-uid",
      email: "admin@example.com",
      email_verified: true,
    }) as any);

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx % 2 === 1) {
        return chainQuery([makeTestUser({ role: "ADMIN" })]);
      }
      return chainQuery([
        {
          id: propertyId,
          airbnbIcalUrl: null,
          vrboIcalUrl: null,
        },
      ]);
    });
    const updateMock = mock.method(db, "update", () => chainQuery([]));

    try {
      (env as any).APP_ENV = "test";
      const okRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/calendar-sync/mock-booking`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer admin-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            source: "AIRBNB",
            checkIn: "2027-12-10",
            checkOut: "2027-12-14",
            syncImmediately: false,
          }),
        }
      );
      assert.equal(okRes.status, 201);
      const okBody = (await okRes.json()) as any;
      assert.equal(okBody.mockUrl, "mock://airbnb?dates=2027-12-10:2027-12-14");
      assert.equal(okBody.syncedToCalendar, false);

      (env as any).APP_ENV = "production";
      const blockedRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/calendar-sync/mock-booking`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer admin-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            source: "AIRBNB",
            checkIn: "2027-12-10",
            checkOut: "2027-12-14",
            syncImmediately: false,
          }),
        }
      );
      assert.equal(blockedRes.status, 403);
    } finally {
      (env as any).APP_ENV = prevAppEnv;
      verifyMock.mock.restore();
      selectMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("PUT /api/trips/:id/journal sanitizes HTML, returns shareUrl, and rejects CANCELLED bookings", async () => {
    const guestId = "11111111-1111-4111-8111-111111111111";
    const bookingId = "66666666-6666-4666-8666-666666666666";
    const journalId = "77777777-7777-4777-8777-777777777777";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "guest-journal-uid",
      email: "guest@example.com",
      email_verified: true,
    }) as any);

    let bookingStatus = "CONFIRMED";
    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      // 1st request: user, booking, existingJournal(none) -> calls 1,2,3
      // 2nd request: user, booking(CANCELLED) -> calls 4,5
      if (selectIdx === 1 || selectIdx === 4) {
        return chainQuery([makeTestUser({ id: guestId, role: "GUEST" })]);
      }
      if (selectIdx === 2 || selectIdx === 5) {
        return chainQuery([{ id: bookingId, status: bookingStatus }]);
      }
      return chainQuery([]);
    });

    let insertedValues: any = null;
    const insertMock = mock.method(db, "insert", () => {
      const builder = chainQuery([
        {
          id: journalId,
          title: "Sedona Desert Adventure",
          contentHtml: "<p>Loved the <strong>red rocks</strong>!</p>",
          shareSlug: "a1b2c3d4e5f60718293a4b5c",
          isShared: true,
          updatedAt: new Date("2026-12-16T18:00:00.000Z"),
        },
      ]);
      builder.values = (vals: any) => {
        insertedValues = vals;
        return builder;
      };
      return builder;
    });

    try {
      const okRes = await fetch(
        `${server.baseUrl}/api/trips/${bookingId}/journal`,
        {
          method: "PUT",
          headers: {
            Authorization: "Bearer guest-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: "Sedona Desert Adventure",
            contentHtml:
              "<p>Loved the <strong>red rocks</strong>!</p><script>alert('xss')</script>",
            isShared: true,
          }),
        }
      );
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as any;
      assert.equal(okBody.journal.id, journalId);
      assert.equal(okBody.journal.isShared, true);
      assert.match(okBody.shareUrl, /\/trips\/shared\/a1b2c3d4e5f60718293a4b5c$/);
      assert.ok(insertedValues);
      assert.equal(insertedValues.contentHtml.includes("<script>"), false);
      assert.match(insertedValues.contentHtml, /<strong>red rocks<\/strong>/);

      // CANCELLED booking cannot save a trip journal
      bookingStatus = "CANCELLED";
      const badRes = await fetch(
        `${server.baseUrl}/api/trips/${bookingId}/journal`,
        {
          method: "PUT",
          headers: {
            Authorization: "Bearer guest-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            title: "Cancelled Trip",
            contentHtml: "<p>Should not save</p>",
            isShared: false,
          }),
        }
      );
      assert.equal(badRes.status, 400);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      insertMock.mock.restore();
    }
  });

  it("GET /api/trips/shared/:slug returns public journal without auth or PII and 404 when private", async () => {
    const slug = "a1b2c3d4e5f60718293a4b5c";
    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx === 1) {
        return chainQuery([
          {
            id: "77777777-7777-4777-8777-777777777777",
            title: "Coastal Family Week",
            contentHtml: "<p>Great sunset walks on the beach.</p>",
            shareSlug: slug,
            updatedAt: new Date("2026-12-16T18:00:00.000Z"),
            authorFirstName: "Morgan",
            checkIn: "2027-07-01",
            checkOut: "2027-07-08",
            propertyId: "88888888-8888-4888-8888-888888888888",
            propertyTitle: "Oceanfront Palm Villa",
            propertyCity: "Malibu",
            propertyState: "CA",
          },
        ]);
      }
      if (selectIdx === 2) {
        return chainQuery([
          {
            id: "99999999-9999-4999-8999-999999999999",
            storageUrl: "https://example.com/villa.jpg",
            caption: "Ocean view",
            isCover: true,
          },
        ]);
      }
      return chainQuery([]);
    });

    try {
      const okRes = await fetch(`${server.baseUrl}/api/trips/shared/${slug}`);
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as any;
      assert.equal(okBody.journal.title, "Coastal Family Week");
      assert.equal(okBody.journal.authorFirstName, "Morgan");
      assert.equal(okBody.journal.propertyCity, "Malibu");
      assert.equal(okBody.journal.coverPhotoUrl, "https://example.com/villa.jpg");
      assert.equal(okBody.journal.email, undefined);
      assert.equal(okBody.journal.streetAddress, undefined);

      // Private / missing slug -> 404
      const missingRes = await fetch(
        `${server.baseUrl}/api/trips/shared/000000000000000000000000`
      );
      assert.equal(missingRes.status, 404);
    } finally {
      selectMock.mock.restore();
    }
  });

  it("Host Plus trip journal highlight endpoints block FREE hosts with HOST_PLUS_REQUIRED and allow PREMIUM hosts to select highlights", async () => {
    const hostId = "11111111-1111-4111-8111-111111111111";
    const propertyId = "88888888-8888-4888-8888-888888888888";
    const highlightId = "99999999-9999-4999-8999-999999999999";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-highlights-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);

    let currentTier: "FREE" | "PREMIUM" = "FREE";
    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      // 1st req (FREE extract): auth user -> call 1
      // 2nd req (FREE selection): auth user -> call 2
      // 3rd req (PREMIUM selection): auth user (3), owned property (4), updatedHighlights (5)
      if (selectIdx === 1 || selectIdx === 2 || selectIdx === 3) {
        return chainQuery([makeTestUser({ id: hostId, role: "HOST", tier: currentTier })]);
      }
      if (selectIdx === 4) {
        return chainQuery([{ id: propertyId }]);
      }
      return chainQuery([
        {
          id: highlightId,
          journalId: "77777777-7777-4777-8777-777777777777",
          headline: "Red Rock Sunrise Views",
          highlightText: "Coffee on the shaded patio overlooking the red rocks was magical.",
          guestFirstName: "Alex",
          stayMonthLabel: "July 2026",
          isSelected: true,
          displayOrder: 0,
          createdAt: new Date("2026-12-16T18:00:00.000Z"),
        },
      ]);
    });

    const txMock = mock.method(db, "transaction", async (cb: any) => {
      const tx = {
        update: () => chainQuery([]),
        select: () => chainQuery([{ id: highlightId }]),
      };
      return await cb(tx);
    });

    try {
      // 1. Non-Host Plus (FREE) member clicking Extract -> 403 HOST_PLUS_REQUIRED
      const freeExtractRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/journal-highlights/extract`,
        {
          method: "POST",
          headers: { Authorization: "Bearer host-token" },
        }
      );
      assert.equal(freeExtractRes.status, 403);
      const freeExtractBody = (await freeExtractRes.json()) as any;
      assert.equal(freeExtractBody.code, "HOST_PLUS_REQUIRED");
      assert.match(freeExtractBody.error, /Host Plus/i);

      // 2. Non-Host Plus (FREE) member trying to save selection -> 403 HOST_PLUS_REQUIRED
      const freeSelectRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/journal-highlights/selection`,
        {
          method: "PUT",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ selectedIds: [highlightId] }),
        }
      );
      assert.equal(freeSelectRes.status, 403);
      const freeSelectBody = (await freeSelectRes.json()) as any;
      assert.equal(freeSelectBody.code, "HOST_PLUS_REQUIRED");

      // 3. Host Plus (PREMIUM) member saves selected highlights -> 200
      currentTier = "PREMIUM";
      const premiumSelectRes = await fetch(
        `${server.baseUrl}/api/properties/${propertyId}/journal-highlights/selection`,
        {
          method: "PUT",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ selectedIds: [highlightId] }),
        }
      );
      assert.equal(premiumSelectRes.status, 200);
      const premiumBody = (await premiumSelectRes.json()) as any;
      assert.equal(premiumBody.selectedCount, 1);
      assert.equal(premiumBody.highlights[0].headline, "Red Rock Sunrise Views");
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      txMock.mock.restore();
    }
  });

  it("PUT /api/properties/:id updates owned property with sanitized HTML and PATCH cover photo promotes cover", async () => {
    const hostId = "11111111-1111-4111-8111-111111111111";
    const propertyId = "88888888-8888-4888-8888-888888888888";
    const photoId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-edit-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      // PUT /api/properties/:id -> auth user (1), existing property (2)
      // PATCH cover -> auth user (3), owned property (4)
      if (selectIdx === 1 || selectIdx === 3) {
        return chainQuery([makeTestUser({ id: hostId, role: "HOST" })]);
      }
      return chainQuery([
        { id: propertyId, airbnbIcalUrl: null, vrboIcalUrl: null },
      ]);
    });

    let updatedFields: any = null;
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([
        {
          id: propertyId,
          title: "Updated Desert Oasis",
          status: "ACTIVE",
          updatedAt: new Date("2026-12-16T20:00:00.000Z"),
        },
      ]);
      builder.set = (vals: any) => {
        updatedFields = vals;
        return builder;
      };
      return builder;
    });

    const txMock = mock.method(db, "transaction", async (cb: any) => {
      const tx = {
        select: () => chainQuery([{ id: photoId }]),
        update: () =>
          chainQuery([
            {
              id: photoId,
              propertyId,
              storageUrl: "https://example.com/photo2.jpg",
              isCover: true,
            },
          ]),
      };
      return await cb(tx);
    });

    try {
      const putRes = await fetch(`${server.baseUrl}/api/properties/${propertyId}`, {
        method: "PUT",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Updated Desert Oasis",
          description:
            "<p>Spacious updated desert retreat with heated pool and views.</p><script>alert(1)</script>",
          propertyType: "entire_home",
          addressLine1: "101 Updated Way",
          city: "Sedona",
          stateProvince: "AZ",
          postalCode: "86336",
          countryCode: "US",
          lat: 34.8697,
          lng: -111.761,
          maxGuests: 6,
          bedrooms: 3,
          beds: 4,
          bathrooms: 2.5,
          baseNightlyRateCents: 31000,
          cleaningFeeCents: 9500,
          securityDepositCents: 25000,
          cancellationPolicy: "MODERATE",
          amenities: ["wifi", "pool"],
          vacationExperiences: ["canyon-red-rocks"],
        }),
      });
      assert.equal(putRes.status, 200);
      const putBody = (await putRes.json()) as any;
      assert.equal(putBody.property.title, "Updated Desert Oasis");
      assert.ok(updatedFields);
      assert.equal(updatedFields.description.includes("<script>"), false);
      assert.equal(updatedFields.baseNightlyRateCents, 31000);

      const coverRes = await fetch(
        `${server.baseUrl}/api/uploads/property-photos/${propertyId}/${photoId}/cover`,
        {
          method: "PATCH",
          headers: { Authorization: "Bearer host-token" },
        }
      );
      assert.equal(coverRes.status, 200);
      const coverBody = (await coverRes.json()) as any;
      assert.equal(coverBody.photo.id, photoId);
      assert.equal(coverBody.photo.isCover, true);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      updateMock.mock.restore();
      txMock.mock.restore();
    }
  });

  it("DELETE /api/properties/:id blocks removal with 409 when upcoming bookings exist and otherwise archives for 3 years", async () => {
    const hostId = "11111111-1111-4111-8111-111111111111";
    const propertyId = "88888888-8888-4888-8888-888888888888";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-archive-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);

    let hasActiveBooking = true;
    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      // 1st req (blocked): auth user (1), owned prop (2), active booking (3)
      // 2nd req (ok): auth user (4), owned prop (5), active booking (6)
      if (selectIdx === 1 || selectIdx === 4) {
        return chainQuery([makeTestUser({ id: hostId, role: "HOST" })]);
      }
      if (selectIdx === 2 || selectIdx === 5) {
        return chainQuery([
          {
            id: propertyId,
            status: "ACTIVE",
            archivedAt: null,
            featuredSubscriptionId: null,
          },
        ]);
      }
      return chainQuery(hasActiveBooking ? [{ id: "booking-active-1" }] : []);
    });

    const archivedAt = new Date("2026-12-16T14:00:00.000Z");
    const updateMock = mock.method(db, "update", () =>
      chainQuery([{ id: propertyId, status: "ARCHIVED", archivedAt }])
    );

    try {
      const conflictRes = await fetch(`${server.baseUrl}/api/properties/${propertyId}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer host-token" },
      });
      assert.equal(conflictRes.status, 409);

      hasActiveBooking = false;
      const okRes = await fetch(`${server.baseUrl}/api/properties/${propertyId}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer host-token" },
      });
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as any;
      assert.equal(okBody.property.status, "ARCHIVED");
      assert.equal(okBody.property.retentionYears, 3);
      assert.equal(okBody.property.deleteAfter, "2029-12-16T14:00:00.000Z");
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("POST /api/properties/import-listing supports Vrbo/Airbnb/Zillow mock import and rejects disallowed domains & SSRF photo URLs", async () => {
    const { env } = await import("../src/config/env.js");
    const prevAppEnv = env.APP_ENV;
    const hostId = "11111111-1111-4111-8111-111111111111";
    const propertyId = "88888888-8888-4888-8888-888888888888";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-import-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);
    const selectMock = mock.method(db, "select", () =>
      chainQuery([makeTestUser({ id: hostId, role: "HOST" })])
    );

    try {
      (env as any).APP_ENV = "test";
      const okRes = await fetch(`${server.baseUrl}/api/properties/import-listing`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: "URL",
          url: "mock://zillow/aspen-cabin",
        }),
      });
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as any;
      assert.equal(okBody.draft.source, "ZILLOW");
      assert.equal(okBody.draft.city, "Aspen");
      assert.ok(okBody.draft.photoUrls.length >= 2);

      // Disallowed domain -> 400
      const badDomainRes = await fetch(`${server.baseUrl}/api/properties/import-listing`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          mode: "URL",
          url: "https://evil.example.com/listing/123",
        }),
      });
      assert.equal(badDomainRes.status, 400);

      // SSRF private metadata IP on photo import -> 400
      const ssrfPhotoRes = await fetch(`${server.baseUrl}/api/uploads/import-photo-url`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          propertyId,
          sourceUrl: "https://169.254.169.254/latest/meta-data",
        }),
      });
      assert.equal(ssrfPhotoRes.status, 400);
    } finally {
      (env as any).APP_ENV = prevAppEnv;
      verifyMock.mock.restore();
      selectMock.mock.restore();
    }
  });

  it("PATCH /api/users/me accepts birthDate, rejects under-18, and returns calculated age", async () => {
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "bday-user-uid",
      email: "bday@example.com",
      email_verified: true,
    }) as any);

    const testUser = makeTestUser({
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      city: "Phoenix",
      stateProvince: "AZ",
    });
    const selectMock = mock.method(db, "select", () => chainQuery([testUser]));
    const updateMock = mock.method(db, "update", () =>
      chainQuery([
        {
          ...testUser,
          birthDate: "1990-05-15",
          age: 36,
        },
      ])
    );

    try {
      // Under-18 birthDate -> 400
      const youngRes = await fetch(`${server.baseUrl}/api/users/me`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          birthDate: "2015-05-15",
        }),
      });
      assert.equal(youngRes.status, 400);

      // Valid adult birthDate -> 200 with birthDate and calculated age
      const okRes = await fetch(`${server.baseUrl}/api/users/me`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          birthDate: "1990-05-15",
        }),
      });
      assert.equal(okRes.status, 200);
      const body = (await okRes.json()) as any;
      assert.equal(body.user.birthDate, "1990-05-15");
      assert.ok(typeof body.user.age === "number" && body.user.age >= 35);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("POST /api/properties/generate-copy requires Host Plus and returns styled headlines & descriptions", async () => {
    const { ai } = await import("../src/lib/vertex.js");
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-copy-uid",
      email: "host-copy@example.com",
      email_verified: true,
    }) as any);
    let activeUser = makeTestUser({ role: "HOST", tier: "FREE" });
    const selectMock = mock.method(db, "select", () => chainQuery([activeUser]));
    const aiMock = mock.method(ai.models, "generateContent", async () => {
      throw new Error("Force deterministic fallback in integration test");
    });

    try {
      // 1. Free host -> 403 HOST_PLUS_REQUIRED with upgrade prompt
      const gatedRes = await fetch(`${server.baseUrl}/api/properties/generate-copy`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          city: "Sedona",
          stateProvince: "AZ",
        }),
      });
      assert.equal(gatedRes.status, 403);
      const gatedBody = (await gatedRes.json()) as any;
      assert.equal(gatedBody.code, "HOST_PLUS_REQUIRED");

      // 2. Host Plus member, missing location context -> 400
      activeUser = makeTestUser({
        role: "HOST",
        tier: "PREMIUM",
        hostPlusExpiresAt: new Date("2028-01-01T00:00:00Z"),
      });
      const missingLocRes = await fetch(`${server.baseUrl}/api/properties/generate-copy`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          propertyType: "villa",
          amenities: ["pool"],
        }),
      });
      assert.equal(missingLocRes.status, 400);

      // 3. Host Plus member with valid address context -> 200
      const okRes = await fetch(`${server.baseUrl}/api/properties/generate-copy`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          addressLine1: "420 Red Canyon Ridge",
          city: "Sedona",
          stateProvince: "AZ",
          postalCode: "86336",
          propertyType: "villa",
          maxGuests: 8,
          bedrooms: 4,
          bathrooms: 3,
          amenities: ["pool", "hot_tub", "wifi"],
          preferredStyle: "ADVENTURE_LOCAL",
        }),
      });
      assert.equal(okRes.status, 200);
      const body = (await okRes.json()) as any;
      assert.equal(body.headlines.length, 3);
      assert.equal(body.descriptions.length, 3);
      assert.equal(body.headlines[0].style, "ADVENTURE_LOCAL");
      assert.equal(body.descriptions[0].style, "ADVENTURE_LOCAL");
      assert.ok(Array.isArray(body.nearbyHighlights) && body.nearbyHighlights.length > 0);
    } finally {
      aiMock.mock.restore();
      verifyMock.mock.restore();
      selectMock.mock.restore();
    }
  });

  it("GET /api/ads/serve returns sourceType for priority rendering and 204 when no active campaigns exist", async () => {
    let emptyMode = false;
    const selectMock = mock.method(db, "select", () =>
      chainQuery(
        emptyMode
          ? []
          : [
              {
                id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
                placement: "HOME_HERO",
                sourceType: "USER_PAID",
                title: "Paid Host Beach Villa Ad",
                imageUrl: "https://storage.googleapis.com/coop-media-vmp-test-517517/ads/villa.jpg",
                targetUrl: "https://example.com/villa",
              },
            ]
      )
    );
    const updateMock = mock.method(db, "update", () => chainQuery([]));

    try {
      const okRes = await fetch(`${server.baseUrl}/api/ads/serve?placement=HOME_HERO&limit=5`);
      assert.equal(okRes.status, 200);
      const body = (await okRes.json()) as any;
      assert.equal(body.sourceType, "USER_PAID");
      assert.equal(body.campaigns.length, 1);
      assert.equal(body.campaigns[0].sourceType, "USER_PAID");

      emptyMode = true;
      const emptyRes = await fetch(`${server.baseUrl}/api/ads/serve?placement=HOME_HERO&limit=5`);
      assert.equal(emptyRes.status, 204);
    } finally {
      selectMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("Admin user groups & fee discount endpoints are restricted to ADMIN only and support CRUD", async () => {
    let activeRole: "GUEST" | "HOST" | "ADMIN" = "HOST";
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "rbac-group-uid",
      email: "rbac@example.com",
      email_verified: true,
    }) as any);

    const selectMock = mock.method(db, "select", () =>
      chainQuery([makeTestUser({ role: activeRole })])
    );

    const createdGroupRow = {
      id: "99999999-9999-4999-8999-999999999999",
      name: "VIP Early Hosts",
      description: "50% off ads, 100% off booking fees",
      bookingServiceFeeDiscountPercent: 100,
      premiumMembershipDiscountPercent: 50,
      featuredPropertyDiscountPercent: 50,
      adCampaignDiscountPercent: 50,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const insertMock = mock.method(db, "insert", () => {
      const builder = chainQuery([createdGroupRow]);
      builder.onConflictDoNothing = () => builder;
      return builder;
    });

    try {
      // Non-admin HOST cannot see or create user groups or email discounts -> 403
      const guestGroupsRes = await fetch(`${server.baseUrl}/api/admin/user-groups`, {
        headers: { Authorization: "Bearer non-admin-token" },
      });
      assert.equal(guestGroupsRes.status, 403);

      const guestCreateRes = await fetch(`${server.baseUrl}/api/admin/user-groups`, {
        method: "POST",
        headers: {
          Authorization: "Bearer non-admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "Unauthorized Group",
          bookingServiceFeeDiscountPercent: 100,
        }),
      });
      assert.equal(guestCreateRes.status, 403);

      const guestDiscountsRes = await fetch(`${server.baseUrl}/api/admin/user-discounts`, {
        headers: { Authorization: "Bearer non-admin-token" },
      });
      assert.equal(guestDiscountsRes.status, 403);

      // ADMIN can create a user group with percentage discount rules -> 201
      activeRole = "ADMIN";
      const adminCreateRes = await fetch(`${server.baseUrl}/api/admin/user-groups`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "VIP Early Hosts",
          description: "50% off ads, 100% off booking fees",
          bookingServiceFeeDiscountPercent: 100,
          premiumMembershipDiscountPercent: 50,
          featuredPropertyDiscountPercent: 50,
          adCampaignDiscountPercent: 50,
          memberEmails: ["vip@example.com"],
        }),
      });
      assert.equal(adminCreateRes.status, 201);
      const body = (await adminCreateRes.json()) as any;
      assert.equal(body.group.name, "VIP Early Hosts");
      assert.equal(body.group.bookingServiceFeeDiscountPercent, 100);
      assert.equal(body.group.adCampaignDiscountPercent, 50);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      insertMock.mock.restore();
    }
  });

  it("GET /api/system-banner returns all active banners and /api/admin/system-messages allows overlaps with >3 warning", async () => {
    let activeRole: "GUEST" | "ADMIN" = "GUEST";
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "banner-test-uid",
      email: "banner@example.com",
      email_verified: true,
    }) as any);

    const existingRows = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        message: "Grand Opening!",
        tone: "SUCCESS",
        startsAt: new Date("2026-12-01T00:00:00Z"),
        endsAt: new Date("2026-12-31T23:59:59Z"),
        createdAt: new Date("2026-12-01T00:00:00Z"),
        updatedAt: new Date("2026-12-01T00:00:00Z"),
      },
      {
        id: "22222222-2222-4222-8222-222222222222",
        message: "Holiday Travel Tip",
        tone: "INFO",
        startsAt: new Date("2026-12-01T00:00:00Z"),
        endsAt: new Date("2026-12-31T23:59:59Z"),
        createdAt: new Date("2026-12-01T00:00:00Z"),
        updatedAt: new Date("2026-12-01T00:00:00Z"),
      },
      {
        id: "33333333-3333-4333-8333-333333333333",
        message: "Weather Advisory",
        tone: "WARNING",
        startsAt: new Date("2026-12-01T00:00:00Z"),
        endsAt: new Date("2026-12-31T23:59:59Z"),
        createdAt: new Date("2026-12-01T00:00:00Z"),
        updatedAt: new Date("2026-12-01T00:00:00Z"),
      },
    ];

    const fourthMessageRow = {
      id: "44444444-4444-4444-8444-444444444444",
      message: "4th Overlapping Banner!",
      tone: "ALERT",
      startsAt: new Date("2026-12-15T00:00:00Z"),
      endsAt: new Date("2026-12-25T00:00:00Z"),
      createdAt: new Date("2026-12-17T12:00:00Z"),
      updatedAt: new Date("2026-12-17T12:00:00Z"),
    };

    let selectStep = 0;
    let mode: "PUBLIC" | "ADMIN_AUTH" = "PUBLIC";
    const selectMock = mock.method(db, "select", () => {
      selectStep += 1;
      if (mode === "PUBLIC") {
        return chainQuery(existingRows);
      }
      if (selectStep % 2 === 1) {
        return chainQuery([makeTestUser({ role: activeRole })]);
      }
      return chainQuery(existingRows);
    });

    const insertMock = mock.method(db, "insert", () => chainQuery([fourthMessageRow]));
    const deleteMock = mock.method(db, "delete", () =>
      chainQuery([{ id: existingRows[0]!.id }])
    );

    try {
      // 1. Public GET returns all active overlapping banners ordered by severity
      mode = "PUBLIC";
      const pubRes = await fetch(`${server.baseUrl}/api/system-banner`);
      assert.equal(pubRes.status, 200);
      const pubBody = (await pubRes.json()) as any;
      assert.equal(pubBody.banners.length, 3);
      assert.equal(pubBody.banners[0].tone, "WARNING");

      // 2. Non-admin POST -> 403
      mode = "ADMIN_AUTH";
      activeRole = "GUEST";
      selectStep = 0;
      const forbiddenRes = await fetch(`${server.baseUrl}/api/admin/system-messages`, {
        method: "POST",
        headers: {
          Authorization: "Bearer guest-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: "Unauthorized", tone: "ALERT" }),
      });
      assert.equal(forbiddenRes.status, 403);

      // 3. ADMIN POST 4th overlapping message -> 201 Created WITH overlapWarning (> 3)
      activeRole = "ADMIN";
      selectStep = 0;
      const createdRes = await fetch(`${server.baseUrl}/api/admin/system-messages`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: "4th Overlapping Banner!",
          tone: "ALERT",
          startsAt: "2026-12-15T00:00:00.000Z",
          endsAt: "2026-12-25T00:00:00.000Z",
        }),
      });
      assert.equal(createdRes.status, 201);
      const createdBody = (await createdRes.json()) as any;
      assert.equal(createdBody.message.message, "4th Overlapping Banner!");
      assert.equal(createdBody.peakConcurrent, 4);
      assert.ok(
        typeof createdBody.overlapWarning === "string" &&
          createdBody.overlapWarning.includes("4")
      );

      // 4. ADMIN DELETE -> 200
      selectStep = 0;
      const deleteRes = await fetch(
        `${server.baseUrl}/api/admin/system-messages/${existingRows[0]!.id}`,
        {
          method: "DELETE",
          headers: { Authorization: "Bearer admin-token" },
        }
      );
      assert.equal(deleteRes.status, 200);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      insertMock.mock.restore();
      deleteMock.mock.restore();
    }
  });

  it("gates AI Assistant (/api/ai/chat/stream) and Trip Journal AI (/api/trips/:id/journal/ai-assist) by Plus membership", async () => {
    const { ai } = await import("../src/lib/vertex.js");
    const bookingId = "77777777-7777-4777-8777-777777777777";
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "ai-gate-uid",
      email: "guest-plus@example.com",
      email_verified: true,
    }) as any);

    let activeUser = makeTestUser({ role: "GUEST", tier: "FREE" });
    let selectCall = 0;
    const selectMock = mock.method(db, "select", () => {
      selectCall += 1;
      if (selectCall === 1) {
        return chainQuery([activeUser]);
      }
      return chainQuery([
        {
          bookingId,
          status: "CONFIRMED",
          guestCount: 4,
          checkIn: "2027-08-01",
          checkOut: "2027-08-05",
          propertyTitle: "Canyon Breeze Villa",
          propertyCity: "Sedona",
          propertyState: "AZ",
        },
      ]);
    });
    const aiMock = mock.method(ai.models, "generateContent", async () => {
      throw new Error("Force deterministic fallback in journal AI test");
    });

    try {
      // 1. Free user calling Toolbar AI Assistant -> 403 PLUS_MEMBERSHIP_REQUIRED
      selectCall = 0;
      const chatGated = await fetch(`${server.baseUrl}/api/ai/chat/stream`, {
        method: "POST",
        headers: {
          Authorization: "Bearer free-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: "Find me a cabin in Sedona" }),
      });
      assert.equal(chatGated.status, 403);
      const chatBody = (await chatGated.json()) as any;
      assert.equal(chatBody.code, "PLUS_MEMBERSHIP_REQUIRED");

      // 2. Host-Plus-only user calling Guest Trip Journal AI -> 403 GUEST_PLUS_REQUIRED
      activeUser = makeTestUser({
        role: "BOTH",
        tier: "PREMIUM",
        guestPlusExpiresAt: null,
        hostPlusExpiresAt: new Date("2028-01-01T00:00:00Z"),
      });
      selectCall = 0;
      const hostOnlyJournalRes = await fetch(
        `${server.baseUrl}/api/trips/${bookingId}/journal/ai-assist`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer host-only-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action: "DRAFT", notes: "Loved the canyon sunrise" }),
        }
      );
      assert.equal(hostOnlyJournalRes.status, 403);
      const hostOnlyBody = (await hostOnlyJournalRes.json()) as any;
      assert.equal(hostOnlyBody.code, "GUEST_PLUS_REQUIRED");

      // 3. Guest Plus user calling Trip Journal AI -> 200 with sanitized HTML
      activeUser = makeTestUser({
        role: "GUEST",
        tier: "PREMIUM",
        guestPlusExpiresAt: new Date("2028-01-01T00:00:00Z"),
        hostPlusExpiresAt: null,
      });
      selectCall = 0;
      const guestPlusJournalRes = await fetch(
        `${server.baseUrl}/api/trips/${bookingId}/journal/ai-assist`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer guest-plus-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action: "DRAFT", notes: "Loved the canyon sunrise" }),
        }
      );
      assert.equal(guestPlusJournalRes.status, 200);
      const journalBody = (await guestPlusJournalRes.json()) as any;
      assert.ok(typeof journalBody.title === "string" && journalBody.title.length > 0);
      assert.ok(
        typeof journalBody.contentHtml === "string" &&
          journalBody.contentHtml.includes("Loved the canyon sunrise")
      );
    } finally {
      aiMock.mock.restore();
      verifyMock.mock.restore();
      selectMock.mock.restore();
    }
  });

  it("PATCH /api/admin/pricing validates and saves per-membership discount percentages", async () => {
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "admin-pricing-uid",
      email: "admin@example.com",
      email_verified: true,
    }) as any);

    const selectMock = mock.method(db, "select", () =>
      chainQuery([makeTestUser({ role: "ADMIN" })])
    );

    let savedValues: any = null;
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([]);
      builder.set = (vals: any) => {
        savedValues = vals;
        return chainQuery([{ id: "default", ...vals }]);
      };
      return builder;
    });

    try {
      // Invalid discount > 100 -> 400
      const invalidRes = await fetch(`${server.baseUrl}/api/admin/pricing`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          bookingServiceFeeBasisPoints: 700,
          premiumMonthlyPriceCents: 499,
          premiumAnnualPriceCents: 4900,
          hostPlusMonthlyPriceCents: 999,
          hostPlusAnnualPriceCents: 9900,
          guestPlusBookingFeeDiscountPercent: 120,
          adHomeHeroDailyPriceCents: 1200,
          adSearchTopDailyPriceCents: 700,
          adListingSidebarDailyPriceCents: 400,
          featuredPropertyMonthlyPriceCents: 1900,
        }),
      });
      assert.equal(invalidRes.status, 400);

      // Valid custom membership discounts -> 200
      const okRes = await fetch(`${server.baseUrl}/api/admin/pricing`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          bookingServiceFeeBasisPoints: 700,
          premiumMonthlyPriceCents: 499,
          premiumAnnualPriceCents: 4900,
          hostPlusMonthlyPriceCents: 999,
          hostPlusAnnualPriceCents: 9900,
          guestPlusBookingFeeDiscountPercent: 30,
          guestPlusAdDiscountPercent: 15,
          guestPlusFeaturedDiscountPercent: 5,
          hostPlusBookingFeeDiscountPercent: 10,
          hostPlusFeaturedDiscountPercent: 25,
          hostPlusAdDiscountPercent: 20,
          adHomeHeroDailyPriceCents: 1200,
          adSearchTopDailyPriceCents: 700,
          adListingSidebarDailyPriceCents: 400,
          featuredPropertyMonthlyPriceCents: 1900,
        }),
      });
      assert.equal(okRes.status, 200);
      const body = (await okRes.json()) as any;
      assert.equal(body.pricing.guestPlusBookingFeeDiscountPercent, 30);
      assert.equal(body.pricing.guestPlusAdDiscountPercent, 15);
      assert.equal(body.pricing.guestPlusFeaturedDiscountPercent, 5);
      assert.equal(body.pricing.hostPlusBookingFeeDiscountPercent, 10);
      assert.equal(body.pricing.hostPlusFeaturedDiscountPercent, 25);
      assert.equal(body.pricing.hostPlusAdDiscountPercent, 20);
      assert.equal(savedValues.hostPlusFeaturedDiscountPercent, 25);
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      updateMock.mock.restore();
    }
  });

  it("GET /api/properties/lookup-address derives city, state, and coordinates from street address & ZIP", async () => {
    const { clearGeocodeCache } = await import("../src/services/geocoding.js");
    clearGeocodeCache();

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-lookup-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);
    const selectMock = mock.method(db, "select", () =>
      chainQuery([makeTestUser({ role: "HOST" })])
    );

    const originalFetch = globalThis.fetch;
    const fetchMock = mock.method(globalThis, "fetch", async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes("geocode.arcgis.com")) {
        // Simulate street miss so Zippopotam.us ZIP fallback derives city & state cleanly
        return new Response(JSON.stringify({ candidates: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("nominatim.openstreetmap.org")) {
        // Simulate street miss so Zippopotam.us ZIP fallback derives city & state cleanly
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("api.zippopotam.us/us/86336")) {
        return new Response(
          JSON.stringify({
            "post code": "86336",
            "country abbreviation": "US",
            places: [
              {
                "place name": "Sedona",
                "state abbreviation": "AZ",
                latitude: "34.8697",
                longitude: "-111.7610",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(input, init);
    });

    try {
      const res = await fetch(
        `${server.baseUrl}/api/properties/lookup-address?addressLine1=${encodeURIComponent(
          "123 Canyon View Rd"
        )}&postalCode=86336&countryCode=US`,
        {
          headers: { Authorization: "Bearer host-token" },
        }
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.resolved.city, "Sedona");
      assert.equal(body.resolved.stateProvince, "AZ");
      assert.equal(body.resolved.postalCode, "86336");
      assert.equal(body.resolved.lat, 34.8697);
      assert.equal(body.resolved.lng, -111.761);
    } finally {
      fetchMock.mock.restore();
      verifyMock.mock.restore();
      selectMock.mock.restore();
      clearGeocodeCache();
    }
  });

  it("GET /api/properties/suggest-addresses returns ZIP-scoped street address suggestions for autofill", async () => {
    const { clearGeocodeCache } = await import("../src/services/geocoding.js");
    clearGeocodeCache();

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-suggest-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);
    const selectMock = mock.method(db, "select", () =>
      chainQuery([makeTestUser({ role: "HOST" })])
    );

    const originalFetch = globalThis.fetch;
    const fetchMock = mock.method(globalThis, "fetch", async (input: any, init?: any) => {
      const url = String(input);
      if (url.includes("api.zippopotam.us/us/86336")) {
        return new Response(
          JSON.stringify({
            "post code": "86336",
            "country abbreviation": "US",
            places: [
              {
                "place name": "Sedona",
                "state abbreviation": "AZ",
                latitude: "34.8697",
                longitude: "-111.7610",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("geocode.arcgis.com") && url.includes("/suggest")) {
        return new Response(
          JSON.stringify({
            suggestions: [
              {
                text: "735 Jordan Rd, Sedona, AZ, 86336, USA",
                magicKey: "mock-magic-key-1",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(input, init);
    });

    try {
      const res = await fetch(
        `${server.baseUrl}/api/properties/suggest-addresses?q=${encodeURIComponent(
          "735 Jord"
        )}&postalCode=86336&countryCode=US`,
        {
          headers: { Authorization: "Bearer host-token" },
        }
      );
      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.suggestions.length, 1);
      assert.equal(body.suggestions[0].addressLine1, "735 Jordan Rd");
      assert.equal(body.suggestions[0].city, "Sedona");
      assert.equal(body.suggestions[0].stateProvince, "AZ");
      assert.equal(body.suggestions[0].postalCode, "86336");
      assert.equal(body.suggestions[0].magicKey, "mock-magic-key-1");
    } finally {
      fetchMock.mock.restore();
      verifyMock.mock.restore();
      selectMock.mock.restore();
      clearGeocodeCache();
    }
  });

  it("Guest/Host messaging endpoints enforce ownership and gate Host Plus AI reply/template drafting", async () => {
    const convId = "88888888-8888-4888-8888-888888888888";
    const hostUserId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const guestUserId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "msg-host-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);

    let activeUser = makeTestUser({ id: hostUserId, role: "HOST", tier: "FREE" });
    let selectStep = 0;
    const selectMock = mock.method(db, "select", () => {
      selectStep += 1;
      if (selectStep === 1) {
        return chainQuery([activeUser]);
      }
      if (selectStep === 2) {
        return chainQuery([
          {
            id: convId,
            guestId: guestUserId,
            hostId: hostUserId,
            propertyTitle: "Canyon Villa",
            propertyCity: "Sedona",
            propertyState: "AZ",
            checkIn: "2027-07-10",
            checkOut: "2027-07-14",
          },
        ]);
      }
      return chainQuery([{ firstName: "Alex", senderId: guestUserId, body: "Is early check-in possible?" }]);
    });

    const insertMock = mock.method(db, "insert", () =>
      chainQuery([
        {
          id: "99999999-9999-4999-8999-999999999999",
          triggerType: "PRE_CHECKIN",
          propertyId: null,
          offsetHours: -72,
          title: "Arrival Info",
          bodyTemplate: "Welcome {{guest_name}}!",
          isEnabled: true,
        },
      ])
    );

    try {
      // 1. Free host trying AI Reply -> 403 HOST_PLUS_REQUIRED
      selectStep = 0;
      const freeAiReply = await fetch(
        `${server.baseUrl}/api/messages/conversations/${convId}/ai-reply`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ hostNotes: "1 PM check-in works" }),
        }
      );
      assert.equal(freeAiReply.status, 403);
      const freeBody = (await freeAiReply.json()) as any;
      assert.equal(freeBody.code, "HOST_PLUS_REQUIRED");

      // 2. Free host trying AI Automation Template -> 403 HOST_PLUS_REQUIRED
      selectStep = 0;
      const freeAiTpl = await fetch(`${server.baseUrl}/api/messages/automations/ai-draft`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ triggerType: "PRE_CHECKIN" }),
      });
      assert.equal(freeAiTpl.status, 403);

      // 3. Host Plus member saving an automation template -> 201
      activeUser = makeTestUser({
        id: hostUserId,
        role: "HOST",
        tier: "PREMIUM",
        hostPlusExpiresAt: new Date("2028-01-01T00:00:00Z"),
      });
      selectStep = 0;
      const emptySelectMock = mock.method(db, "select", () => {
        selectStep += 1;
        if (selectStep === 1) return chainQuery([activeUser]);
        return chainQuery([]);
      });
      try {
        const saveRes = await fetch(`${server.baseUrl}/api/messages/automations`, {
          method: "PUT",
          headers: {
            Authorization: "Bearer host-plus-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            triggerType: "PRE_CHECKIN",
            propertyId: null,
            offsetHours: -72,
            title: "Arrival Info",
            bodyTemplate: "Welcome {{guest_name}} to {{property_title}}!",
            isEnabled: true,
          }),
        });
        assert.equal(saveRes.status, 201);
        const saved = (await saveRes.json()) as any;
        assert.equal(saved.template.triggerType, "PRE_CHECKIN");
      } finally {
        emptySelectMock.mock.restore();
      }
    } finally {
      verifyMock.mock.restore();
      selectMock.mock.restore();
      insertMock.mock.restore();
    }
  });

  it("Host pricing strategy endpoints save strategy rules and gate AI recommendations to Host Plus", async () => {
    const { ai } = await import("../src/lib/vertex.js");
    const propId = "12121212-1212-4121-8121-121212121212";
    const hostId = "34343434-3434-4343-8343-343434343434";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-pricing-uid",
      email: "host@example.com",
      email_verified: true,
    }) as any);

    let activeUser = makeTestUser({ id: hostId, role: "HOST", tier: "FREE" });
    let selectCall = 0;
    const selectMock = mock.method(db, "select", () => {
      selectCall += 1;
      if (selectCall === 1) return chainQuery([activeUser]);
      return chainQuery([
        {
          id: propId,
          title: "Desert Oasis Villa",
          propertyType: "villa",
          city: "Sedona",
          stateProvince: "AZ",
          baseNightlyRateCents: 25_000,
          maxGuests: 6,
          amenities: ["pool", "hot_tub"],
        },
      ]);
    });

    const updateMock = mock.method(db, "update", () =>
      chainQuery([
        {
          id: propId,
          baseNightlyRateCents: 25_000,
          pricingStrategy: "WEEKEND_PREMIUM",
          weekendNightlyRateCents: 31_000,
          weekendDays: [5, 6],
          weeklyDiscountPercent: 0,
          monthlyDiscountPercent: 0,
          minNights: 2,
          maxNights: 30,
        },
      ])
    );

    const aiMock = mock.method(ai.models, "generateContent", async () => {
      throw new Error("Force deterministic fallback in AI pricing test");
    });

    try {
      // 1. PUT pricing strategy succeeds for any host
      selectCall = 0;
      const saveRes = await fetch(`${server.baseUrl}/api/properties/${propId}/pricing-strategy`, {
        method: "PUT",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          pricingStrategy: "WEEKEND_PREMIUM",
          baseNightlyRateCents: 25_000,
          weekendNightlyRateCents: 31_000,
          weekendDays: [5, 6],
          minNights: 2,
          maxNights: 30,
        }),
      });
      assert.equal(saveRes.status, 200);
      const saveBody = (await saveRes.json()) as any;
      assert.equal(saveBody.property.pricingStrategy, "WEEKEND_PREMIUM");
      assert.equal(saveBody.property.weekendNightlyRateCents, 31_000);

      // 2. Free host calling AI Recommend Strategy -> 403 HOST_PLUS_REQUIRED
      selectCall = 0;
      const gatedRes = await fetch(
        `${server.baseUrl}/api/properties/${propId}/pricing-strategy/ai-suggest`,
        {
          method: "POST",
          headers: { Authorization: "Bearer host-token" },
        }
      );
      assert.equal(gatedRes.status, 403);
      const gatedBody = (await gatedRes.json()) as any;
      assert.equal(gatedBody.code, "HOST_PLUS_REQUIRED");

      // 3. Host Plus member calling AI Recommend Strategy -> 200
      activeUser = makeTestUser({
        id: hostId,
        role: "HOST",
        tier: "PREMIUM",
        hostPlusExpiresAt: new Date("2028-01-01T00:00:00Z"),
      });
      selectCall = 0;
      const okAiRes = await fetch(
        `${server.baseUrl}/api/properties/${propId}/pricing-strategy/ai-suggest`,
        {
          method: "POST",
          headers: { Authorization: "Bearer host-plus-token" },
        }
      );
      assert.equal(okAiRes.status, 200);
      const aiBody = (await okAiRes.json()) as any;
      assert.equal(aiBody.recommendation.recommendedStrategy, "SMART_BALANCED");
      assert.ok(aiBody.recommendation.weekendNightlyRateCents >= 25_000);
    } finally {
      aiMock.mock.restore();
      updateMock.mock.restore();
      selectMock.mock.restore();
      verifyMock.mock.restore();
    }
  });

  it("allows advertisers to modify, cancel (with Stripe settlement), and delete their own ad campaigns", async () => {
    const advertiserId = "77777777-7777-4777-8777-777777777771";
    const campaignId = "88888888-8888-4888-8888-888888888881";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "advertiser-uid-1",
      email: "advertiser@example.com",
      email_verified: true,
    }) as any);

    const advertiser = makeTestUser({ id: advertiserId, email: "advertiser@example.com", role: "HOST" });

    let existingCampaign: any = {
      id: campaignId,
      advertiserUserId: advertiserId,
      propertyId: null,
      sourceType: "USER_PAID",
      placement: "SEARCH_TOP",
      title: "Original Summer Deal",
      imageUrl: "https://storage.googleapis.com/bucket/original.jpg",
      targetUrl: "https://example.com/original",
      activeWindow: '["2027-07-01T00:00:00Z","2027-07-08T00:00:00Z")',
      amountPaidCents: 4900,
      stripePaymentIntentId: "pi_ad_123",
      status: "PENDING_REVIEW",
      impressionsCount: 0,
      clicksCount: 0,
      createdAt: new Date("2026-12-17T00:00:00Z"),
      updatedAt: new Date("2026-12-17T00:00:00Z"),
    };

    let selectCount = 0;
    const selectMock = mock.method(db, "select", () => {
      selectCount += 1;
      if (selectCount === 1) return chainQuery([advertiser]);
      return chainQuery(existingCampaign ? [existingCampaign] : []);
    });

    const updatePayloads: any[] = [];
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([]);
      builder.set = (vals: any) => {
        updatePayloads.push(vals);
        existingCampaign = { ...existingCampaign, ...vals };
        builder.returning = () => Promise.resolve([existingCampaign]);
        return builder;
      };
      return builder;
    });

    const deleteMock = mock.method(db, "delete", () => {
      const builder = chainQuery([{ id: campaignId }]);
      builder.returning = () => Promise.resolve([{ id: campaignId }]);
      return builder;
    });

    const cancelPiMock = mock.method(
      stripe.paymentIntents,
      "cancel",
      async () => ({ id: "pi_ad_123", status: "canceled" }) as any
    );
    const refundMock = mock.method(
      stripe.refunds,
      "create",
      async () => ({ id: "re_ad_123", status: "succeeded" }) as any
    );

    try {
      // 1. Modify title & URL on PENDING_REVIEW campaign -> 200
      selectCount = 0;
      const patchRes = await fetch(`${server.baseUrl}/api/ads/my-campaigns/${campaignId}`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer adv-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Updated Summer Villa Deal",
          targetUrl: "https://example.com/updated",
        }),
      });
      assert.equal(patchRes.status, 200);
      const patchBody = (await patchRes.json()) as any;
      assert.equal(patchBody.campaign.title, "Updated Summer Villa Deal");
      assert.equal(patchBody.campaign.targetUrl, "https://example.com/updated");
      assert.equal(patchBody.campaign.startAt, "2027-07-01T00:00:00.000Z");

      // 2. Trying to change placement after payment -> 400
      selectCount = 0;
      const badPlacementRes = await fetch(`${server.baseUrl}/api/ads/my-campaigns/${campaignId}`, {
        method: "PATCH",
        headers: {
          Authorization: "Bearer adv-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ placement: "HOME_HERO" }),
      });
      assert.equal(badPlacementRes.status, 400);

      // 3. Cancel paid PENDING_REVIEW campaign -> issues Stripe refund + sets CANCELLED
      selectCount = 0;
      const cancelRes = await fetch(`${server.baseUrl}/api/ads/my-campaigns/${campaignId}/cancel`, {
        method: "POST",
        headers: { Authorization: "Bearer adv-token" },
      });
      assert.equal(cancelRes.status, 200);
      const cancelBody = (await cancelRes.json()) as any;
      assert.equal(cancelBody.campaign.status, "CANCELLED");
      assert.equal(cancelBody.refundedCents, 4900);
      assert.equal(refundMock.mock.callCount(), 1);

      // 4. Delete campaign -> 200 deletedId
      selectCount = 0;
      const deleteRes = await fetch(`${server.baseUrl}/api/ads/my-campaigns/${campaignId}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer adv-token" },
      });
      assert.equal(deleteRes.status, 200);
      const deleteBody = (await deleteRes.json()) as any;
      assert.equal(deleteBody.deletedId, campaignId);

      // 5. Deleting an unpaid PENDING_PAYMENT campaign cancels the Stripe PaymentIntent
      existingCampaign = {
        ...existingCampaign,
        status: "PENDING_PAYMENT",
        stripePaymentIntentId: "pi_unpaid_456",
      };
      selectCount = 0;
      const deleteUnpaidRes = await fetch(`${server.baseUrl}/api/ads/my-campaigns/${campaignId}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer adv-token" },
      });
      assert.equal(deleteUnpaidRes.status, 200);
      const deleteUnpaidBody = (await deleteUnpaidRes.json()) as any;
      assert.equal(deleteUnpaidBody.paymentIntentCancelled, true);
      assert.equal(cancelPiMock.mock.callCount(), 1);

      // 6. Unowned/missing campaign -> 404
      existingCampaign = null;
      selectCount = 0;
      const missingRes = await fetch(`${server.baseUrl}/api/ads/my-campaigns/${campaignId}`, {
        method: "DELETE",
        headers: { Authorization: "Bearer adv-token" },
      });
      assert.equal(missingRes.status, 404);
    } finally {
      refundMock.mock.restore();
      cancelPiMock.mock.restore();
      deleteMock.mock.restore();
      updateMock.mock.restore();
      selectMock.mock.restore();
      verifyMock.mock.restore();
    }
  });

  it("saves host account-level default pricing strategy and applies custom pricing strategy on POST /api/properties", async () => {
    const hostId = "99999999-9999-4999-8999-999999999991";
    const newPropId = "99999999-9999-4999-8999-999999999992";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-default-pricing-uid",
      email: "host.pricing@example.com",
      email_verified: true,
    }) as any);

    let hostUser = makeTestUser({
      id: hostId,
      email: "host.pricing@example.com",
      role: "HOST",
      defaultPricingStrategy: null,
    });

    const selectMock = mock.method(db, "select", () => chainQuery([hostUser]));

    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([]);
      builder.set = (vals: any) => {
        hostUser = { ...hostUser, ...vals };
        builder.returning = () =>
          Promise.resolve([{ defaultPricingStrategy: vals.defaultPricingStrategy }]);
        return builder;
      };
      return builder;
    });

    const insertedPayloads: any[] = [];
    const insertMock = mock.method(db, "insert", () => {
      const builder = chainQuery([{ id: newPropId, status: "DRAFT" }]);
      builder.values = (vals: any) => {
        insertedPayloads.push(vals);
        return builder;
      };
      return builder;
    });

    try {
      // 1. Save host account-wide default pricing strategy
      const putDefRes = await fetch(`${server.baseUrl}/api/users/me/default-pricing-strategy`, {
        method: "PUT",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          pricingStrategy: "WEEKEND_PREMIUM",
          weekendPremiumPercent: 25,
          weekendDays: [5, 6],
          minNights: 2,
          maxNights: 21,
        }),
      });
      assert.equal(putDefRes.status, 200);
      const putDefBody = (await putDefRes.json()) as any;
      assert.equal(putDefBody.hasCustomDefault, true);
      assert.equal(putDefBody.defaultPricingStrategy.pricingStrategy, "WEEKEND_PREMIUM");
      assert.equal(putDefBody.defaultPricingStrategy.weekendPremiumPercent, 25);

      // 2. Create a property with custom per-property SMART_BALANCED strategy & seasonal override
      const createRes = await fetch(`${server.baseUrl}/api/properties`, {
        method: "POST",
        headers: {
          Authorization: "Bearer host-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Custom Strategy Mountain Cabin",
          description: "<p>A spacious mountain cabin with panoramic views and hot tub.</p>",
          propertyType: "cabin",
          addressLine1: "400 Alpine Ridge Rd",
          city: "Aspen",
          stateProvince: "CO",
          postalCode: "81611",
          countryCode: "US",
          lat: 39.1911,
          lng: -106.8175,
          maxGuests: 6,
          bedrooms: 3,
          beds: 4,
          bathrooms: 2.5,
          baseNightlyRateCents: 30_000,
          pricingStrategy: "SMART_BALANCED",
          weekendNightlyRateCents: 38_000,
          weekendDays: [5, 6],
          weeklyDiscountPercent: 12,
          monthlyDiscountPercent: 25,
          minNights: 2,
          maxNights: 30,
          rateOverrides: [
            {
              startDate: "2027-12-20",
              endDate: "2028-01-03",
              nightlyRateCents: 45_000,
              label: "Winter Holidays",
              minNights: 4,
            },
          ],
          cleaningFeeCents: 12_000,
          securityDepositCents: 30_000,
          cancellationPolicy: "MODERATE",
          amenities: ["wifi", "hot_tub"],
          vacationExperiences: [],
        }),
      });
      assert.equal(createRes.status, 201);
      assert.equal(insertedPayloads.length, 2);
      assert.equal(insertedPayloads[0].pricingStrategy, "SMART_BALANCED");
      assert.equal(insertedPayloads[0].weekendNightlyRateCents, 38_000);
      assert.equal(insertedPayloads[0].weeklyDiscountPercent, 12);
      assert.equal(insertedPayloads[1][0].label, "Winter Holidays");
      assert.equal(insertedPayloads[1][0].dateRange, "[2027-12-20,2028-01-03)");
    } finally {
      insertMock.mock.restore();
      updateMock.mock.restore();
      selectMock.mock.restore();
      verifyMock.mock.restore();
    }
  });

  it("gates AI Smart Pricing Agent endpoints and AI_DYNAMIC / AI_ADJUSTED seasons to Host Plus members", async () => {
    const hostId = "99999999-9999-4999-8999-999999999995";
    const propId = "99999999-9999-4999-8999-999999999996";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-ai-agent-uid",
      email: "host.ai.agent@example.com",
      email_verified: true,
    }) as any);

    let activeUser = makeTestUser({
      id: hostId,
      email: "host.ai.agent@example.com",
      role: "HOST",
      tier: "FREE",
      hostPlusExpiresAt: null,
    });

    let selectCount = 0;
    const selectMock = mock.method(db, "select", () => {
      selectCount += 1;
      if (selectCount === 1) return chainQuery([activeUser]);
      return chainQuery([]); // No local comps -> deterministic fallback
    });

    const { ai } = await import("../src/lib/vertex.js");
    const aiMock = mock.method(ai.models, "generateContent", async () => ({
      text: JSON.stringify({
        aiSuggestedNightlyRateCents: 28_000,
        recommendedWeekendNightlyRateCents: 33_500,
        recommendedMinNights: 2,
        recommendedMaxNights: 30,
        recommendedWeeklyDiscountPercent: 10,
        recommendedMonthlyDiscountPercent: 20,
        rationale: "Sedona 3-bedroom villa with pool commands $280/night base.",
        seasonalSuggestions: [
          {
            label: "Peak Spring",
            startDate: "2027-03-10",
            endDate: "2027-04-15",
            aiSuggestedRateCents: 36_000,
            minNights: 3,
            demandLevel: "PEAK",
            rationale: "High spring hiking demand in Sedona.",
          },
        ],
      }),
    }) as any);

    const insertPayloads: any[] = [];
    const insertMock = mock.method(db, "insert", () => {
      const builder = chainQuery([
        {
          id: "99999999-9999-4999-8999-999999999997",
          dateRange: "[2027-03-10,2027-04-15)",
          nightlyRateCents: 33_500,
          label: "Peak Spring",
          minNights: 3,
          pricingMode: "AI_ADJUSTED",
          aiSuggestedRateCents: 36_000,
          adjustmentType: "DOLLARS",
          adjustmentValue: -2_500,
          aiRationale: "High spring hiking demand in Sedona.",
        },
      ]);
      builder.values = (vals: any) => {
        insertPayloads.push(vals);
        return builder;
      };
      return builder;
    });

    try {
      // 1. Free host calling AI Pricing Agent -> 403 HOST_PLUS_REQUIRED
      selectCount = 0;
      const freeEstimateRes = await fetch(
        `${server.baseUrl}/api/properties/ai-pricing-agent/estimate`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer free-host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            propertyType: "villa",
            city: "Sedona",
            stateProvince: "AZ",
            bedrooms: 3,
            bathrooms: 2.5,
            maxGuests: 6,
            amenities: ["pool", "wifi"],
          }),
        }
      );
      assert.equal(freeEstimateRes.status, 403);
      const freeBody = (await freeEstimateRes.json()) as any;
      assert.equal(freeBody.code, "HOST_PLUS_REQUIRED");

      // 2. Free host trying to save an AI_ADJUSTED seasonal override -> 403 HOST_PLUS_REQUIRED
      selectCount = 0;
      const freeSeasonRes = await fetch(
        `${server.baseUrl}/api/properties/${propId}/rate-overrides`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer free-host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            startDate: "2027-03-10",
            endDate: "2027-04-15",
            nightlyRateCents: 33_500,
            label: "Peak Spring",
            pricingMode: "AI_ADJUSTED",
            aiSuggestedRateCents: 36_000,
            adjustmentType: "DOLLARS",
            adjustmentValue: -2_500,
          }),
        }
      );
      assert.equal(freeSeasonRes.status, 403);

      // 3. Host Plus member calling AI Pricing Agent -> 200 with estimate + seasonal suggestions
      activeUser = makeTestUser({
        id: hostId,
        email: "host.ai.agent@example.com",
        role: "HOST",
        tier: "PREMIUM",
        hostPlusExpiresAt: new Date("2028-01-01T00:00:00Z"),
      });
      selectCount = 0;
      const plusEstimateRes = await fetch(
        `${server.baseUrl}/api/properties/ai-pricing-agent/estimate`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer plus-host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            propertyType: "villa",
            city: "Sedona",
            stateProvince: "AZ",
            bedrooms: 3,
            bathrooms: 2.5,
            maxGuests: 6,
            amenities: ["pool", "wifi"],
          }),
        }
      );
      assert.equal(plusEstimateRes.status, 200);
      const plusBody = (await plusEstimateRes.json()) as any;
      assert.equal(plusBody.estimate.aiSuggestedNightlyRateCents, 28_000);
      assert.equal(plusBody.estimate.seasonalSuggestions[0].label, "Peak Spring");

      // 4. Host Plus member saving AI_ADJUSTED seasonal override ($360 - $25 = $335) -> 201
      selectMock.mock.restore();
      const selectForOverrideMock = mock.method(db, "select", () => {
        selectCount += 1;
        if (selectCount === 1) return chainQuery([activeUser]);
        return chainQuery([{ id: propId }]);
      });
      try {
        selectCount = 0;
        const plusSeasonRes = await fetch(
          `${server.baseUrl}/api/properties/${propId}/rate-overrides`,
          {
            method: "POST",
            headers: {
              Authorization: "Bearer plus-host-token",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              startDate: "2027-03-10",
              endDate: "2027-04-15",
              nightlyRateCents: 36_000,
              label: "Peak Spring",
              minNights: 3,
              pricingMode: "AI_ADJUSTED",
              aiSuggestedRateCents: 36_000,
              adjustmentType: "DOLLARS",
              adjustmentValue: -2_500,
              aiRationale: "High spring hiking demand in Sedona.",
            }),
          }
        );
        assert.equal(plusSeasonRes.status, 201);
        assert.equal(insertPayloads[0].pricingMode, "AI_ADJUSTED");
        assert.equal(insertPayloads[0].nightlyRateCents, 33_500);
      } finally {
        selectForOverrideMock.mock.restore();
      }
    } finally {
      insertMock.mock.restore();
      aiMock.mock.restore();
      selectMock.mock.restore();
      verifyMock.mock.restore();
    }
  });

  it("sends host replies via Email and SMS channels and saves sendEmail/sendSms on automation templates", async () => {
    const hostId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
    const guestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
    const convId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-channels-uid",
      email: "host.channels@example.com",
      email_verified: true,
    }) as any);

    const hostUser = makeTestUser({
      id: hostId,
      email: "host.channels@example.com",
      firstName: "Jordan",
      role: "HOST",
    });
    const guestUser = makeTestUser({
      id: guestId,
      email: "guest.channels@example.com",
      phoneNumber: "+15550109999",
      phoneVerifiedAt: new Date(),
      emailNotificationsEnabled: true,
      smsNotificationsEnabled: true,
    });

    let selectIdx = 0;
    const selectMock = mock.method(db, "select", () => {
      selectIdx += 1;
      if (selectIdx === 1) return chainQuery([hostUser]);
      if (selectIdx === 2) {
        return chainQuery([
          {
            id: convId,
            guestId,
            hostId,
            subject: "Red Rock Retreat (2027-07-10 to 2027-07-14)",
            propertyTitle: "Red Rock Retreat",
          },
        ]);
      }
      return chainQuery([guestUser]);
    });

    const insertedMessages: any[] = [];
    const insertMock = mock.method(db, "insert", () => {
      const builder = chainQuery([]);
      builder.values = (vals: any) => {
        insertedMessages.push(vals);
        builder.returning = () =>
          Promise.resolve([{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4", ...vals }]);
        return builder;
      };
      return builder;
    });

    const updateMock = mock.method(db, "update", () => chainQuery([]));

    try {
      selectIdx = 0;
      const sendRes = await fetch(
        `${server.baseUrl}/api/messages/conversations/${convId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            body: "Hi Alex! Your smart lock code is 2468.",
            sendEmail: true,
            sendSms: true,
          }),
        }
      );
      assert.equal(sendRes.status, 201);
      const sendBody = (await sendRes.json()) as any;
      assert.equal(sendBody.message.sentViaEmail, true);
      assert.equal(sendBody.message.sentViaSms, true);
      assert.equal(sendBody.message.emailDeliveryStatus, "MOCK_SENT");
      assert.equal(sendBody.message.smsDeliveryStatus, "MOCK_SENT");
      assert.equal(insertedMessages[0].sentViaEmail, true);
      assert.equal(insertedMessages[0].sentViaSms, true);
    } finally {
      updateMock.mock.restore();
      insertMock.mock.restore();
      selectMock.mock.restore();
      verifyMock.mock.restore();
    }
  });

  it("serves /api/financials summary, CSV exports, and per-property local tax rules CRUD", async () => {
    const hostId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
    const propertyId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
    const taxRuleId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3";

    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "host-fin-uid",
      email: "host.fin@example.com",
      email_verified: true,
    }) as any);

    const hostUser = makeTestUser({
      id: hostId,
      email: "host.fin@example.com",
      role: "HOST",
    });

    const hostProperty = {
      id: propertyId,
      title: "Canyon View Loft",
      city: "Sedona",
      stateProvince: "AZ",
      status: "ACTIVE",
    };

    const sampleBookingRow = {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4",
      propertyId,
      propertyTitle: "Canyon View Loft",
      propertyCity: "Sedona",
      propertyState: "AZ",
      guestFirstName: "Morgan",
      guestLastName: "Lee",
      checkIn: "2026-09-01",
      checkOut: "2026-09-04",
      guestCount: 2,
      status: "COMPLETED",
      payoutStatus: "PAID",
      payoutAt: new Date("2026-09-02T12:00:00.000Z"),
      nightlyRateSnapshotCents: 20_000,
      cleaningFeeSnapshotCents: 10_000,
      serviceFeeCents: 3000,
      taxTotalCents: 4550,
      taxLineItemsSnapshot: [
        {
          ruleId: taxRuleId,
          name: "Arizona Lodging Tax",
          taxType: "PERCENTAGE",
          rateBasisPoints: 650,
          flatAmountCents: 0,
          amountCents: 4550,
        },
      ],
      totalAmountCents: 77_550,
      createdAt: new Date("2026-08-01T00:00:00.000Z"),
    };

    const sampleTaxRule = {
      id: taxRuleId,
      propertyId,
      name: "Arizona Lodging Tax",
      taxType: "PERCENTAGE",
      rateBasisPoints: 650,
      flatAmountCents: 0,
      appliesToCleaningFee: true,
      isActive: true,
    };

    let mode: "summary" | "createTax" | "unownedTax" | "patchTax" | "deleteTax" = "summary";
    let selectStep = 0;

    const selectMock = mock.method(db, "select", () => {
      selectStep += 1;
      if (selectStep === 1) return chainQuery([hostUser]);
      if (mode === "summary") {
        if (selectStep === 2) return chainQuery([hostProperty]);
        if (selectStep === 3) return chainQuery([sampleBookingRow]);
        return chainQuery([sampleTaxRule]);
      }
      if (mode === "unownedTax") {
        return chainQuery([]);
      }
      return chainQuery([{ id: propertyId }]);
    });

    const insertMock = mock.method(db, "insert", () => {
      const builder = chainQuery([]);
      builder.values = (vals: any) => {
        builder.returning = () => Promise.resolve([{ id: taxRuleId, ...vals }]);
        return builder;
      };
      return builder;
    });

    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([]);
      builder.set = (vals: any) => {
        builder.returning = () => Promise.resolve([{ ...sampleTaxRule, ...vals }]);
        return builder;
      };
      return builder;
    });

    const deleteMock = mock.method(db, "delete", () => {
      const builder = chainQuery([]);
      builder.returning = () => Promise.resolve([{ id: taxRuleId }]);
      return builder;
    });

    try {
      // 1. GET /api/financials/host/summary
      mode = "summary";
      selectStep = 0;
      const summaryRes = await fetch(
        `${server.baseUrl}/api/financials/host/summary?startDate=2026-09-01&endDate=2026-09-30`,
        { headers: { Authorization: "Bearer host-token" } }
      );
      assert.equal(summaryRes.status, 200);
      const summaryBody = (await summaryRes.json()) as any;
      assert.equal(summaryBody.report.summary.confirmedBookingsCount, 1);
      assert.equal(summaryBody.report.summary.bookedNights, 3);
      assert.equal(summaryBody.report.summary.availableNights, 30);
      assert.equal(summaryBody.report.summary.occupancyPercent, 10);
      assert.equal(summaryBody.report.summary.taxCollectedCents, 4550);
      assert.equal(summaryBody.report.summary.netHostEarningsExclTaxCents, 70_000);
      assert.equal(summaryBody.taxRules.length, 1);

      // 2. GET /api/financials/host/export.csv?report=taxes
      mode = "summary";
      selectStep = 0;
      const csvRes = await fetch(
        `${server.baseUrl}/api/financials/host/export.csv?report=taxes&startDate=2026-09-01&endDate=2026-09-30`,
        { headers: { Authorization: "Bearer host-token" } }
      );
      assert.equal(csvRes.status, 200);
      assert.match(csvRes.headers.get("content-type") ?? "", /text\/csv/i);
      assert.match(
        csvRes.headers.get("content-disposition") ?? "",
        /vmp-host-tax-report-2026-09-01-to-2026-09-30\.csv/
      );
      const csvText = await csvRes.text();
      assert.match(csvText, /Arizona Lodging Tax,PERCENTAGE,6\.5%,1,700\.00,45\.50/);

      // 3. POST /api/financials/properties/:propertyId/taxes (unowned -> 404)
      mode = "unownedTax";
      selectStep = 0;
      const unownedRes = await fetch(
        `${server.baseUrl}/api/financials/properties/${propertyId}/taxes`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: "City Occupancy Tax",
            taxType: "PERCENTAGE",
            rateBasisPoints: 350,
            appliesToCleaningFee: true,
          }),
        }
      );
      assert.equal(unownedRes.status, 404);

      // 4. POST /api/financials/properties/:propertyId/taxes (owned -> 201)
      mode = "createTax";
      selectStep = 0;
      const createTaxRes = await fetch(
        `${server.baseUrl}/api/financials/properties/${propertyId}/taxes`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            name: "City Occupancy Tax",
            taxType: "PERCENTAGE",
            rateBasisPoints: 350,
            appliesToCleaningFee: true,
          }),
        }
      );
      assert.equal(createTaxRes.status, 201);
      const createdTaxBody = (await createTaxRes.json()) as any;
      assert.equal(createdTaxBody.taxRule.name, "City Occupancy Tax");
      assert.equal(createdTaxBody.taxRule.rateBasisPoints, 350);

      // 5. PATCH /api/financials/properties/:propertyId/taxes/:taxId -> 200
      mode = "patchTax";
      selectStep = 0;
      const patchTaxRes = await fetch(
        `${server.baseUrl}/api/financials/properties/${propertyId}/taxes/${taxRuleId}`,
        {
          method: "PATCH",
          headers: {
            Authorization: "Bearer host-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ isActive: false }),
        }
      );
      assert.equal(patchTaxRes.status, 200);
      const patchBody = (await patchTaxRes.json()) as any;
      assert.equal(patchBody.taxRule.isActive, false);

      // 6. DELETE /api/financials/properties/:propertyId/taxes/:taxId -> 200
      mode = "deleteTax";
      selectStep = 0;
      const deleteTaxRes = await fetch(
        `${server.baseUrl}/api/financials/properties/${propertyId}/taxes/${taxRuleId}`,
        {
          method: "DELETE",
          headers: { Authorization: "Bearer host-token" },
        }
      );
      assert.equal(deleteTaxRes.status, 200);
      const deleteBody = (await deleteTaxRes.json()) as any;
      assert.equal(deleteBody.deletedId, taxRuleId);
    } finally {
      deleteMock.mock.restore();
      updateMock.mock.restore();
      insertMock.mock.restore();
      selectMock.mock.restore();
      verifyMock.mock.restore();
    }
  });

  it("does not mask DB errors as 401 in requireAuth and falls back cleanly on missing users columns (42703)", async () => {
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "admin-uid-42703",
      email: "admin@example.com",
      email_verified: true,
    }) as any);

    const missingColumnErr = Object.assign(
      new Error('column "email_notifications_enabled" does not exist'),
      { code: "42703" }
    );
    const selectMock = mock.method(db, "select", () => {
      throw missingColumnErr;
    });
    const executeMock = mock.method(db, "execute", async () => ({
      rows: [
        {
          id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
          auth_uid: "admin-uid-42703",
          email: "admin@example.com",
          email_verified_at: new Date().toISOString(),
          phone_number: "+13025668029",
          phone_verified_at: new Date().toISOString(),
          role: "ADMIN",
          tier: "FREE",
          first_name: "Mark",
          last_name: "Cooper",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    }) as any);

    try {
      const res = await fetch(`${server.baseUrl}/api/users/me`, {
        headers: { Authorization: "Bearer valid-admin-token" },
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.user.role, "ADMIN");
      assert.equal(body.user.email, "admin@example.com");
      assert.equal(body.user.emailNotificationsEnabled, true);
      assert.equal(body.user.smsNotificationsEnabled, true);
    } finally {
      executeMock.mock.restore();
      selectMock.mock.restore();
      verifyMock.mock.restore();
    }
  });

  it("POST /api/checkout/confirm-subscription verifies Stripe session and immediately activates Host Plus for ADMIN users", async () => {
    const adminId = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";
    const verifyMock = mock.method(getAuth(), "verifyIdToken", async () => ({
      uid: "admin-sub-uid",
      email: "admin@example.com",
      email_verified: true,
    }) as any);

    const adminUser = makeTestUser({
      id: adminId,
      email: "admin@example.com",
      role: "ADMIN",
      stripeCustomerId: "cus_admin_123",
      tier: "FREE",
    });

    const periodEnd = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
    const sessionRetrieveMock = mock.method(
      stripe.checkout.sessions,
      "retrieve",
      async () =>
        ({
          id: "cs_test_host_plus_123",
          mode: "subscription",
          status: "complete",
          payment_status: "paid",
          customer: "cus_admin_123",
          subscription: "sub_host_plus_123",
          metadata: {
            userId: adminId,
            planType: "HOST_PLUS",
          },
        }) as any
    );

    const subRetrieveMock = mock.method(
      stripe.subscriptions,
      "retrieve",
      async () =>
        ({
          id: "sub_host_plus_123",
          status: "active",
          customer: "cus_admin_123",
          metadata: {
            userId: adminId,
            planType: "HOST_PLUS",
          },
          items: {
            data: [{ current_period_end: periodEnd }],
          },
        }) as any
    );

    let updatedUserVals: any = null;
    const updateMock = mock.method(db, "update", () => {
      const builder = chainQuery([]);
      builder.set = (vals: any) => {
        updatedUserVals = vals;
        return builder;
      };
      return builder;
    });

    let selectCount = 0;
    const selectMock = mock.method(db, "select", () => {
      selectCount += 1;
      if (selectCount === 1) return chainQuery([adminUser]);
      if (selectCount === 2) {
        return chainQuery([
          {
            guestPlusExpiresAt: null,
            guestPlusSubscriptionId: null,
            hostPlusExpiresAt: null,
            hostPlusSubscriptionId: null,
          },
        ]);
      }
      return chainQuery([
        {
          tier: "PREMIUM",
          premiumExpiresAt: new Date(periodEnd * 1000),
          guestPlusExpiresAt: null,
          hostPlusExpiresAt: new Date(periodEnd * 1000),
        },
      ]);
    });

    try {
      const res = await fetch(`${server.baseUrl}/api/checkout/confirm-subscription`, {
        method: "POST",
        headers: {
          Authorization: "Bearer admin-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ sessionId: "cs_test_host_plus_123" }),
      });

      assert.equal(res.status, 200);
      const body = (await res.json()) as any;
      assert.equal(body.synced, true);
      assert.equal(body.hasHostPlus, true);
      assert.equal(body.hasGuestPlus, false);
      assert.equal(updatedUserVals.tier, "PREMIUM");
      assert.equal(updatedUserVals.hostPlusSubscriptionId, "sub_host_plus_123");
      assert.ok(updatedUserVals.hostPlusExpiresAt instanceof Date);
    } finally {
      selectMock.mock.restore();
      updateMock.mock.restore();
      subRetrieveMock.mock.restore();
      sessionRetrieveMock.mock.restore();
      verifyMock.mock.restore();
    }
  });
});
