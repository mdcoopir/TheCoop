import "./helpers/setup-env.js";
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { errorHandler } from "../src/middleware/error-handler.js";
import { validate } from "../src/middleware/validate.js";
import {
  requireRole,
  requireVerifiedIdentity,
  type AuthenticatedRequest,
} from "../src/middleware/auth.js";
import { makeTestUser } from "./helpers/drizzle-mock.js";

function createMockRes() {
  const res: any = {
    statusCode: 200,
    body: undefined as any,
    locals: {} as Record<string, any>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe("errorHandler middleware", () => {
  it("maps PostgreSQL 23P01 exclusion violation to HTTP 409", () => {
    const res = createMockRes();
    errorHandler({ code: "23P01", message: "conflicting key value" }, {} as any, res, () => {});
    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /no longer available/i);
  });

  it("preserves explicit statusCode and message on domain errors", () => {
    const res = createMockRes();
    const err = Object.assign(new Error("Maximum guests allowed is 4"), { statusCode: 400 });
    errorHandler(err, {} as any, res, () => {});
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Maximum guests allowed is 4");
  });

  it("hides internal error messages for unhandled 500 errors", () => {
    const consoleMock = mock.method(console, "error", () => {});
    try {
      const res = createMockRes();
      errorHandler(new Error("Sensitive DB connection string"), {} as any, res, () => {});
      assert.equal(res.statusCode, 500);
      assert.equal(res.body.error, "Internal server error");
      assert.equal(consoleMock.mock.callCount(), 1);
    } finally {
      consoleMock.mock.restore();
    }
  });
});

describe("validate middleware", () => {
  it("parses body/query/params and calls next on valid input", () => {
    const middleware = validate({
      body: z.object({ guestCount: z.number().int().min(1) }),
      query: z.object({ page: z.coerce.number().int().default(1) }),
      params: z.object({ id: z.string().uuid() }),
    });
    const req: any = {
      body: { guestCount: 2 },
      query: { page: "3" },
      params: { id: "11111111-1111-4111-8111-111111111111" },
    };
    const res = createMockRes();
    let nextCalled = false;

    middleware(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.deepEqual(res.locals.validatedQuery, { page: 3 });
  });

  it("returns HTTP 400 with field paths when Zod validation fails", () => {
    const middleware = validate({
      body: z.object({
        checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        guestCount: z.number().int().min(1),
      }),
    });
    const req: any = { body: { checkIn: "bad-date", guestCount: 0 } };
    const res = createMockRes();
    let nextCalled = false;

    middleware(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "Validation failed");
    assert.equal(res.body.details.length, 2);
    assert.deepEqual(
      res.body.details.map((d: any) => d.path),
      ["checkIn", "guestCount"]
    );
  });
});

describe("auth guard middlewares", () => {
  it("requireVerifiedIdentity rejects missing profile or partial verification", () => {
    const res1 = createMockRes();
    requireVerifiedIdentity({} as AuthenticatedRequest, res1, () => {
      assert.fail("should not call next");
    });
    assert.equal(res1.statusCode, 403);

    const res2 = createMockRes();
    requireVerifiedIdentity(
      { currentUser: makeTestUser({ phoneVerifiedAt: null }) } as AuthenticatedRequest,
      res2,
      () => {
        assert.fail("should not call next");
      }
    );
    assert.equal(res2.statusCode, 403);
    assert.deepEqual(res2.body.verificationStatus, {
      emailVerified: true,
      phoneVerified: false,
    });
  });

  it("requireVerifiedIdentity passes when both email and phone are verified", () => {
    const res = createMockRes();
    let called = false;
    requireVerifiedIdentity(
      { currentUser: makeTestUser() } as AuthenticatedRequest,
      res,
      () => {
        called = true;
      }
    );
    assert.equal(called, true);
  });

  it("requireRole enforces allowed roles", () => {
    const adminOnly = requireRole(["ADMIN"]);
    const resDenied = createMockRes();
    adminOnly(
      { currentUser: makeTestUser({ role: "HOST" }) } as AuthenticatedRequest,
      resDenied,
      () => assert.fail("HOST should not pass ADMIN guard")
    );
    assert.equal(resDenied.statusCode, 403);

    const resAllowed = createMockRes();
    let allowed = false;
    adminOnly(
      { currentUser: makeTestUser({ role: "ADMIN" }) } as AuthenticatedRequest,
      resAllowed,
      () => {
        allowed = true;
      }
    );
    assert.equal(allowed, true);
  });
});
