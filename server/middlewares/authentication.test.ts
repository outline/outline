import { errToString } from "@shared/utils/error";
import { randomString } from "@shared/random";
import { Scope } from "@shared/types";
import {
  buildUser,
  buildTeam,
  buildAdmin,
  buildApiKey,
  buildOAuthAuthentication,
} from "@server/test/factories";
import { AccessRestrictedError } from "@server/errors";
import { buildMockContext, mockAccessGuard } from "@server/test/support";
import { AuthenticationType } from "@server/types";
import auth from "./authentication";

describe("Authentication middleware", () => {
  describe("with session JWT", () => {
    it("should authenticate with correct session token", async () => {
      const user = await buildUser();
      const authMiddleware = auth();
      const ctx = buildMockContext({
        request: {
          get: vi.fn(() => `Bearer ${user.getSessionToken()}`),
        },
        cache: {},
      });
      await authMiddleware(ctx, vi.fn());
      expect(ctx.auth?.user.id).toEqual(user.id);
    });

    it("should return error with invalid session token", async () => {
      const user = await buildUser();
      const authMiddleware = auth();

      try {
        const ctx = buildMockContext({
          request: {
            get: vi.fn(() => `Bearer ${user.getSessionToken()}error`),
          },
          cache: {},
        });
        await authMiddleware(ctx, vi.fn());
      } catch (e) {
        expect(errToString(e)).toBe("Invalid token");
      }
    });

    it("should return error if AuthenticationType mismatches", async () => {
      const user = await buildUser();
      const authMiddleware = auth({
        type: AuthenticationType.API,
      });

      try {
        const ctx = buildMockContext({
          request: {
            get: vi.fn(() => `Bearer ${user.getSessionToken()}`),
          },
          cache: {},
        });
        await authMiddleware(ctx, vi.fn());
      } catch (e) {
        expect(errToString(e)).toBe("Invalid authentication type");
      }
    });
  });

  describe("with API key", () => {
    it("should authenticate user with valid API key", async () => {
      const user = await buildUser();
      const authMiddleware = auth();
      const key = await buildApiKey({ userId: user.id });
      const ctx = buildMockContext({
        request: {
          get: vi.fn(() => `Bearer ${key.value}`),
        },
        cache: {},
      });
      await authMiddleware(ctx, vi.fn());
      expect(ctx.auth?.user.id).toEqual(user.id);
    });
    it("should authenticate with global read scope on read endpoints", async () => {
      const user = await buildUser();
      const authMiddleware = auth();
      const key = await buildApiKey({
        userId: user.id,
        scope: [Scope.Read],
      });

      const ctx = buildMockContext({
        originalUrl: "/api/auth.info",
        request: {
          url: "/auth.info",
          get: vi.fn(() => `Bearer ${key.value}`),
        },
        cache: {},
      });

      await authMiddleware(ctx, vi.fn());
      expect(ctx.auth?.user.id).toEqual(user.id);
    });

    it("should return 403 authorization error when scope does not match", async () => {
      const user = await buildUser();
      const authMiddleware = auth();
      const key = await buildApiKey({
        userId: user.id,
        scope: [Scope.Read],
      });

      try {
        const ctx = buildMockContext({
          originalUrl: "/api/documents.create",
          request: {
            url: "/documents.create",
            get: vi.fn(() => `Bearer ${key.value}`),
          },
          cache: {},
        });
        await authMiddleware(ctx, vi.fn());
        throw new Error("Expected error to be thrown");
      } catch (e) {
        expect(e).toHaveProperty("status", 403);
        expect(e).toHaveProperty("id", "authorization_error");
        expect(errToString(e)).toContain(
          "does not have access to this resource"
        );
      }
    });

    it("should return error with invalid API key", async () => {
      const authMiddleware = auth();

      try {
        const ctx = buildMockContext({
          request: {
            get: vi.fn(() => `Bearer ${randomString(38)}`),
          },
          cache: {},
        });
        await authMiddleware(ctx, vi.fn());
      } catch (e) {
        expect(errToString(e)).toBe("Invalid API key");
      }
    });
  });

  describe("with OAuth access token", () => {
    it("should authenticate user with valid OAuth access token", async () => {
      const user = await buildUser();
      const authMiddleware = auth();
      const authentication = await buildOAuthAuthentication({
        user,
        scope: [Scope.Read],
      });

      const ctx = buildMockContext({
        originalUrl: "/api/users.info",
        request: {
          url: "/users.info",
          get: vi.fn(() => `Bearer ${authentication.accessToken}`),
        },
        cache: {},
      });

      await authMiddleware(ctx, vi.fn());
      expect(ctx.auth?.user.id).toEqual(user.id);
    });

    it("should return error with invalid scope", async () => {
      const user = await buildUser();
      const authMiddleware = auth();
      const authentication = await buildOAuthAuthentication({
        user,
        scope: [Scope.Read],
      });

      try {
        const ctx = buildMockContext({
          originalUrl: "/api/documents.create",
          request: {
            url: "/documents.create",
            get: vi.fn(() => `Bearer ${authentication.accessToken}`),
          },
          cache: {},
        });
        await authMiddleware(ctx, vi.fn());
      } catch (e) {
        expect(errToString(e)).toContain(
          "does not have access to this resource"
        );
      }
    });

    it("should return error with OAuth access token in body", async () => {
      const user = await buildUser();
      const authMiddleware = auth();
      const authentication = await buildOAuthAuthentication({
        user,
        scope: [Scope.Read],
      });
      try {
        const ctx = buildMockContext({
          originalUrl: "/api/users.info",
          request: {
            url: "/users.info",
            get: vi.fn(() => null),
            body: {
              token: authentication.accessToken,
            },
          },
          cache: {},
        });
        await authMiddleware(ctx, vi.fn());
      } catch (e) {
        expect(errToString(e)).toContain(
          "must be passed in the Authorization header"
        );
      }
    });
  });

  it("should return error message if no auth token is available", async () => {
    const authMiddleware = auth();

    try {
      const ctx = buildMockContext({
        request: {
          get: vi.fn(() => "error"),
        },
        cache: {},
      });
      await authMiddleware(ctx, vi.fn());
    } catch (e) {
      expect(errToString(e)).toBe(
        'Bad Authorization header format. Format is "Authorization: Bearer <token>"'
      );
    }
  });

  it("should allow passing session token in a cookie", async () => {
    const user = await buildUser();
    const authMiddleware = auth();
    const ctx = buildMockContext({
      request: {
        get: vi.fn(() => null),
      },
      cookies: {
        get: vi.fn(() => user.getSessionToken()),
      },
      cache: {},
    });
    await authMiddleware(ctx, vi.fn());
    expect(ctx.auth?.user.id).toEqual(user.id);
  });

  it("should return error with session token as a GET param", async () => {
    const user = await buildUser();
    const authMiddleware = auth();

    await expect(
      authMiddleware(
        buildMockContext({
          request: {
            get: vi.fn(() => null),
            query: {
              token: user.getSessionToken(),
            },
          },
          cache: {},
        }),
        vi.fn()
      )
    ).rejects.toThrow(
      "Session token must be passed in the cookie or Authorization header"
    );
  });

  it("should return error with session token in body params", async () => {
    const user = await buildUser();
    const authMiddleware = auth();

    await expect(
      authMiddleware(
        buildMockContext({
          request: {
            get: vi.fn(() => null),
            body: {
              token: user.getSessionToken(),
            },
          },
          cache: {},
        }),
        vi.fn()
      )
    ).rejects.toThrow(
      "Session token must be passed in the cookie or Authorization header"
    );
  });

  it("should not accept transfer token as a GET param", async () => {
    const user = await buildUser();
    const authMiddleware = auth();

    await expect(
      authMiddleware(
        buildMockContext({
          request: {
            get: vi.fn(() => null),
            query: {
              token: user.getTransferToken(),
            },
          },
          cache: {},
        }),
        vi.fn()
      )
    ).rejects.toThrow(
      "Session token must be passed in the cookie or Authorization header"
    );
  });

  it("should not accept transfer token in the Authorization header", async () => {
    const user = await buildUser();
    const authMiddleware = auth();

    await expect(
      authMiddleware(
        buildMockContext({
          request: {
            get: vi.fn(() => `Bearer ${user.getTransferToken()}`),
          },
          cache: {},
        }),
        vi.fn()
      )
    ).rejects.toThrow("Invalid token");
  });

  it("should return an error for suspended users", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({
      suspendedAt: new Date(),
      suspendedById: admin.id,
    });
    const authMiddleware = auth();
    let error;

    try {
      const ctx = buildMockContext({
        request: {
          get: vi.fn(() => `Bearer ${user.getSessionToken()}`),
        },
        cache: {},
      });
      await authMiddleware(ctx, vi.fn());
    } catch (err) {
      error = err;
    }

    expect(errToString(error)).toEqual(
      "Your access has been suspended by a workspace admin"
    );
    expect(error).toHaveProperty("errorData.adminEmail", admin.email);
  });

  it("should return an error for deleted team", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    await team.destroy();
    const authMiddleware = auth();
    let error;

    try {
      const ctx = buildMockContext({
        request: {
          get: vi.fn(() => `Bearer ${user.getSessionToken()}`),
        },
        cache: {},
      });
      await authMiddleware(ctx, vi.fn());
    } catch (err) {
      error = err;
    }

    expect(errToString(error)).toEqual("Invalid token");
  });
  describe("with skip", () => {
    it("should ignore credentials when skip returns true", async () => {
      const user = await buildUser();
      const apiKey = await buildApiKey({
        userId: user.id,
        scope: ["/api/documents.info"],
      });
      const next = vi.fn();
      const authMiddleware = auth({
        optional: true,
        skip: (ctx) => !!ctx.query.sig,
      });
      const ctx = buildMockContext({
        request: {
          get: vi.fn(() => `Bearer ${apiKey.value}`),
        },
        query: { sig: "signature" },
        originalUrl: "/api/files.get?sig=signature",
        cache: {},
      });
      await authMiddleware(ctx, next);
      expect(next).toHaveBeenCalled();
      expect(ctx.auth).toEqual({});
    });

    it("should authenticate when skip returns false", async () => {
      const user = await buildUser();
      const next = vi.fn();
      const authMiddleware = auth({
        optional: true,
        skip: (ctx) => !!ctx.query.sig,
      });
      const ctx = buildMockContext({
        request: {
          get: vi.fn(() => `Bearer ${user.getSessionToken()}`),
        },
        query: {},
        cache: {},
      });
      await authMiddleware(ctx, next);
      expect(next).toHaveBeenCalled();
      expect(ctx.auth?.user.id).toEqual(user.id);
    });
  });

  describe("with an access guard", () => {
    const accessGuard = mockAccessGuard();

    const buildContext = (header: string | null, cookie?: string) =>
      buildMockContext({
        originalUrl: "/api/auth.info",
        request: {
          url: "/auth.info",
          ip: "203.0.113.1",
          get: vi.fn(() => header),
        },
        cookies: { get: vi.fn(() => cookie) },
        cache: {},
      });

    it("should pass the user, team, ip and source to the guard", async () => {
      const user = await buildUser();
      await auth()(buildContext(`Bearer ${user.getSessionToken()}`), vi.fn());

      expect(accessGuard).toHaveBeenCalledWith({
        team: expect.objectContaining({ id: user.teamId }),
        user: expect.objectContaining({ id: user.id }),
        ip: "203.0.113.1",
        source: "api",
      });
    });

    it("should deny every token type when the guard throws", async () => {
      accessGuard.mockImplementation(() => {
        throw AccessRestrictedError();
      });
      const user = await buildUser();
      const apiKey = await buildApiKey({ userId: user.id });
      const oauth = await buildOAuthAuthentication({
        user,
        scope: [Scope.Read],
      });
      const contexts = [
        buildContext(null, user.getSessionToken()),
        buildContext(`Bearer ${apiKey.value}`),
        buildContext(`Bearer ${oauth.accessToken}`),
      ];

      for (const ctx of contexts) {
        const next = vi.fn();
        await expect(auth()(ctx, next)).rejects.toMatchObject({
          status: 403,
          id: "access_restricted",
        });
        expect(next).not.toHaveBeenCalled();
      }
      expect(accessGuard).toHaveBeenCalledTimes(3);
    });

    it("should deny rather than downgrade optional authentication", async () => {
      accessGuard.mockImplementation(() => {
        throw AccessRestrictedError();
      });
      const user = await buildUser();
      const ctx = buildContext(`Bearer ${user.getSessionToken()}`);

      await expect(
        auth({ optional: true })(ctx, vi.fn())
      ).rejects.toMatchObject({ id: "access_restricted" });
      expect(ctx.auth).toBeUndefined();
    });
  });
});
