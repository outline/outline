import { addDays, addHours, subHours, subMinutes } from "date-fns";
import JWT from "jsonwebtoken";
import { vi } from "vitest";
import { Plan, TeamPreference } from "@shared/types";
import { Team, User } from "@server/models";
import { buildAdmin, buildTeam, buildUser } from "@server/test/factories";
import {
  getJWTPayload,
  getUserForEmailSigninToken,
  getUserForJWT,
} from "./jwt";
import type { AppContext } from "@server/types";

/**
 * Minimal Koa context stub exposing only the request IP.
 */
function buildContext(ip = "127.0.0.1") {
  return { request: { ip } } as unknown as AppContext;
}

describe("getUserForEmailSigninToken", () => {
  it("should return the user for a valid token", async () => {
    const user = await buildUser();
    const ctx = buildContext();
    const token = user.getEmailSigninToken(ctx);

    const result = await getUserForEmailSigninToken(ctx, token);
    expect(result.id).toEqual(user.id);
  });

  it("should reject a token that was already used", async () => {
    const user = await buildUser();
    const ctx = buildContext();
    const token = user.getEmailSigninToken(ctx);

    await getUserForEmailSigninToken(ctx, token);
    await expect(getUserForEmailSigninToken(ctx, token)).rejects.toThrow(
      "Token has already been used"
    );
  });

  it("should allow only one of several concurrent redemptions", async () => {
    const user = await buildUser();
    const ctx = buildContext();
    const token = user.getEmailSigninToken(ctx);

    const results = await Promise.allSettled([
      getUserForEmailSigninToken(ctx, token),
      getUserForEmailSigninToken(ctx, token),
      getUserForEmailSigninToken(ctx, token),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("should not use a token that fails the IP check", async () => {
    const user = await buildUser();
    const ctx = buildContext();
    const token = user.getEmailSigninToken(ctx);

    await expect(
      getUserForEmailSigninToken(buildContext("10.0.0.1"), token)
    ).rejects.toThrow("Token mismatch");

    const result = await getUserForEmailSigninToken(ctx, token);
    expect(result.id).toEqual(user.id);
  });

  it("should reject an expired token", async () => {
    const user = await buildUser();
    const ctx = buildContext();
    const token = JWT.sign(
      {
        id: user.id,
        ip: ctx.request.ip,
        createdAt: subMinutes(new Date(), 11).toISOString(),
        type: "email-signin",
      },
      user.jwtSecret
    );

    await expect(getUserForEmailSigninToken(ctx, token)).rejects.toThrow(
      "Expired token"
    );
  });

  it("should reject a token signed with another secret", async () => {
    const user = await buildUser();
    const ctx = buildContext();
    const token = JWT.sign(
      {
        id: user.id,
        ip: ctx.request.ip,
        createdAt: new Date().toISOString(),
        type: "email-signin",
      },
      "wrong-secret"
    );

    await expect(getUserForEmailSigninToken(ctx, token)).rejects.toThrow(
      "Invalid token"
    );
  });
});

describe("getUserForJWT", () => {
  it("should return the user for a valid token", async () => {
    const user = await buildUser();
    const token = user.getSessionToken();

    const result = await getUserForJWT(token);
    expect(result.user.id).toEqual(user.id);
  });

  it("should reject a token with an invalid user id", async () => {
    for (const id of [{ foo: "bar" }, "not-a-uuid", undefined]) {
      const token = JWT.sign({ id, type: "session" }, "secret");
      await expect(getUserForJWT(token)).rejects.toThrow("Invalid token");
    }
  });

  it("should reject a token with a wrong signature for a suspended user", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({
      teamId: admin.teamId,
      suspendedAt: new Date(),
      suspendedById: admin.id,
    });
    const token = JWT.sign({ id: user.id, type: "session" }, "wrong-secret");

    await expect(getUserForJWT(token)).rejects.toThrow("Invalid token");
  });

  it("should reject a valid token for a suspended user", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({
      teamId: admin.teamId,
      suspendedAt: new Date(),
      suspendedById: admin.id,
    });
    const token = user.getSessionToken();

    await expect(getUserForJWT(token)).rejects.toMatchObject({
      id: "user_suspended",
    });
  });

  it("should reject a transfer token that was already used", async () => {
    const user = await buildUser();
    const token = user.getTransferToken();

    await getUserForJWT(token, ["transfer"]);
    await expect(getUserForJWT(token, ["transfer"])).rejects.toThrow(
      "Token has already been used"
    );
  });

  it("should allow only one of several concurrent transfer token redemptions", async () => {
    const user = await buildUser();
    const token = user.getTransferToken();

    const results = await Promise.allSettled([
      getUserForJWT(token, ["transfer"]),
      getUserForJWT(token, ["transfer"]),
      getUserForJWT(token, ["transfer"]),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("should not consume a transfer token that fails the type check", async () => {
    const user = await buildUser();
    const token = user.getTransferToken();

    await expect(getUserForJWT(token)).rejects.toThrow("Invalid token");

    const result = await getUserForJWT(token, ["transfer"]);
    expect(result.user.id).toEqual(user.id);
  });

  describe("session length", () => {
    const buildSession = async (daysAgo: number) => {
      const team = await buildTeam();
      team.setPreference(TeamPreference.SessionLengthDays, 7);
      await team.save();
      const user = await buildUser({ teamId: team.id });
      const iat = Math.floor(
        subHours(new Date(), daysAgo * 24).getTime() / 1000
      );
      return JWT.sign({ id: user.id, type: "session", iat }, user.jwtSecret);
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("should reject a session older than the session length", async () => {
      vi.spyOn(Team.prototype, "plan", "get").mockReturnValue(Plan.Business);
      const token = await buildSession(8);

      await expect(getUserForJWT(token)).rejects.toThrow("Expired token");
    });

    it("should allow a session within the session length", async () => {
      vi.spyOn(Team.prototype, "plan", "get").mockReturnValue(Plan.Business);
      const token = await buildSession(6);

      const result = await getUserForJWT(token);
      expect(result.user).toBeTruthy();
    });

    it("should ignore the session length without the entitlement", async () => {
      vi.spyOn(Team.prototype, "plan", "get").mockReturnValue(Plan.Community);
      const token = await buildSession(8);

      const result = await getUserForJWT(token);
      expect(result.user).toBeTruthy();
    });

    it("should reject a collaboration token whose session has expired", async () => {
      vi.spyOn(Team.prototype, "plan", "get").mockReturnValue(Plan.Business);
      const session = await buildSession(8);
      const { id, iat = 0 } = getJWTPayload(session);
      const user = await User.findByPk(id, { rejectOnEmpty: true });
      const token = user.getCollaborationToken(iat);

      await expect(getUserForJWT(token, ["collaboration"])).rejects.toThrow(
        "Expired token"
      );
    });

    it("should limit the expiry of a collaboration token to its session", async () => {
      vi.spyOn(Team.prototype, "plan", "get").mockReturnValue(Plan.Business);
      const session = await buildSession(6.5);
      const { id, iat = 0 } = getJWTPayload(session);
      const user = await User.findByPk(id, { rejectOnEmpty: true });
      const token = user.getCollaborationToken(iat);

      const { expiresAt } = await getUserForJWT(token, ["collaboration"]);
      expect(expiresAt).toEqual(addDays(new Date(iat * 1000), 7));
    });

    it("should reject a collaboration token without a session", async () => {
      const user = await buildUser();
      const token = JWT.sign(
        {
          id: user.id,
          expiresAt: addHours(new Date(), 24).toISOString(),
          type: "collaboration",
        },
        user.jwtSecret
      );

      await expect(getUserForJWT(token, ["collaboration"])).rejects.toThrow(
        "Expired token"
      );
    });

    it("should reject a session older than three months without the entitlement", async () => {
      vi.spyOn(Team.prototype, "plan", "get").mockReturnValue(Plan.Community);
      const token = await buildSession(100);

      await expect(getUserForJWT(token)).rejects.toThrow("Expired token");
    });
  });
});
