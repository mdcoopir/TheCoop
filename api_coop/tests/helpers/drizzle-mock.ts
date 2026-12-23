/**
 * Creates a chainable, thenable stub mimicking Drizzle's query builder methods
 * (.from, .innerJoin, .leftJoin, .where, .limit, .orderBy, .set, .values, .returning).
 */
export function chainQuery<T>(result: T): any {
  const builder: Record<string, any> = {
    then(onFulfilled: (value: T) => any, onRejected?: (reason: any) => any) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };

  for (const method of [
    "from",
    "innerJoin",
    "leftJoin",
    "where",
    "limit",
    "orderBy",
    "set",
    "values",
    "returning",
  ]) {
    builder[method] = () => builder;
  }

  return builder;
}

export function makeTestUser(overrides: Record<string, any> = {}) {
  const now = new Date("2027-01-01T00:00:00Z");
  return {
    id: "11111111-1111-4111-8111-111111111111",
    authUid: "firebase-uid-1",
    email: "guest@example.com",
    emailVerifiedAt: now,
    phoneNumber: "+15550001111",
    phoneVerifiedAt: now,
    role: "GUEST" as const,
    tier: "FREE" as const,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    premiumExpiresAt: null,
    guestPlusExpiresAt: null,
    guestPlusSubscriptionId: null,
    hostPlusExpiresAt: null,
    hostPlusSubscriptionId: null,
    adFreeExpiresAt: null,
    adFreeSubscriptionId: null,
    stripeConnectAccountId: null,
    firstName: "Test",
    lastName: "User",
    addressLine1: null,
    addressLine2: null,
    city: null,
    stateProvince: null,
    postalCode: null,
    countryCode: null,
    birthDate: null,
    age: null,
    vacationExperiences: null,
    avatarUrl: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
