import { subMinutes } from "date-fns";
import JWT from "jsonwebtoken";
import isUUID from "validator/lib/isUUID";
import type { FindOptions } from "sequelize";
import { Minute } from "@shared/utils/time";
import { Team, User } from "@server/models";
import Redis from "@server/storage/redis";
import { AuthenticationError, UserSuspendedError } from "../errors";
import { hash } from "./crypto";
import { RedisPrefixHelper } from "./RedisPrefixHelper";
import type { AppContext } from "@server/types";

/**
 * Decodes a JWT token and returns its payload without verifying the
 * signature.
 *
 * @param token the JWT token to decode.
 * @returns the decoded token payload.
 * @throws AuthenticationError if the token is missing or cannot be decoded.
 */
export function getJWTPayload(token: string) {
  let payload;
  if (!token) {
    throw AuthenticationError("Missing token");
  }

  try {
    payload = JWT.decode(token);

    if (!payload) {
      throw AuthenticationError("Invalid token");
    }

    return payload as JWT.JwtPayload;
  } catch (_err) {
    throw AuthenticationError("Unable to decode token");
  }
}

/**
 * Retrieves the user associated with a JWT token, validating the token's type and expiration.
 *
 * @param token The JWT token to validate and extract the user from.
 * @param allowedTypes An array of allowed token types (default: ["session"]). The token's type must be included in this array to be considered valid.
 * @returns An object containing the user associated with the token, an optional service string if included in the token's payload, and the time the token expires at if it has one, limited by the team's session length.
 * @throws AuthenticationError if the token is missing, invalid, expired, or if the token's type is not allowed.
 * @throws UserSuspendedError if the user associated with the token is suspended.
 */
export async function getUserForJWT(
  token: string,
  allowedTypes = ["session"]
): Promise<{ user: User; service?: string; expiresAt?: Date }> {
  const payload = getJWTPayload(token);
  let expiresAt = payload.expiresAt ? new Date(payload.expiresAt) : undefined;

  if (!allowedTypes.includes(payload.type)) {
    throw AuthenticationError("Invalid token");
  }

  // check the token is within it's expiration time
  if (expiresAt && expiresAt < new Date()) {
    throw AuthenticationError("Expired token");
  }

  const user = await User.findByPk(getUserId(payload), {
    include: [
      {
        model: Team,
        as: "team",
        required: true,
      },
    ],
  });
  if (!user) {
    throw AuthenticationError("Invalid token");
  }

  try {
    JWT.verify(token, user.jwtSecret);
  } catch (_err) {
    throw AuthenticationError("Invalid token");
  }

  if (payload.type === "session" || payload.type === "collaboration") {
    // A collaboration token lives no longer than the session that issued it.
    const iat = payload.type === "session" ? payload.iat : payload.sessionIat;
    const issuedAt = typeof iat === "number" ? new Date(iat * 1000) : undefined;
    if (!issuedAt || user.team.isSessionExpired(issuedAt)) {
      throw AuthenticationError("Expired token");
    }

    const sessionExpiresAt = user.team.getSessionExpiresAt(issuedAt);
    if (!expiresAt || sessionExpiresAt < expiresAt) {
      expiresAt = sessionExpiresAt;
    }
  }

  if (user.isSuspended) {
    const suspendingAdmin = user.suspendedById
      ? await User.findByPk(user.suspendedById)
      : undefined;
    throw UserSuspendedError({
      adminEmail: suspendingAdmin?.email || undefined,
    });
  }

  if (payload.type === "transfer") {
    // If the user has made a single API request since the transfer token was
    // created then it's no longer valid, they'll need to sign in again.
    if (
      user.lastActiveAt &&
      payload.createdAt &&
      user.lastActiveAt > new Date(payload.createdAt)
    ) {
      throw AuthenticationError("Token has already been used");
    }

    // Atomically claim the token so concurrent requests cannot both redeem it.
    const claimed = await Redis.defaultClient.set(
      RedisPrefixHelper.getTransferTokenKey(hash(token)),
      "1",
      "PX",
      Minute.ms * 2,
      "NX"
    );
    if (!claimed) {
      throw AuthenticationError("Token has already been used");
    }
  }

  return {
    user,
    service: payload.service as string | undefined,
    expiresAt,
  };
}

/**
 * Retrieves the user associated with an email sign-in token, validating the
 * token's type, expiration, and originating IP address. A valid token is
 * marked as used, so each token can only be redeemed once.
 *
 * @param ctx the Koa context of the current request.
 * @param token the email sign-in token to validate.
 * @returns the user associated with the token.
 * @throws AuthenticationError if the token is invalid, expired, from a different IP, or already used.
 */
export async function getUserForEmailSigninToken(
  ctx: AppContext,
  token: string
): Promise<User> {
  const payload = getJWTPayload(token);

  if (payload.type !== "email-signin") {
    throw AuthenticationError("Invalid token");
  }

  // check the token is within it's expiration time
  if (payload.createdAt) {
    if (new Date(payload.createdAt) < subMinutes(new Date(), 10)) {
      throw AuthenticationError("Expired token");
    }
  }

  if (payload.ip !== ctx.request.ip) {
    throw AuthenticationError("Token mismatch");
  }

  const user = await User.scope("withTeam").findByPk(getUserId(payload), {
    rejectOnEmpty: true,
  });

  try {
    JWT.verify(token, user.jwtSecret);
  } catch (_err) {
    throw AuthenticationError("Invalid token");
  }

  // Atomically claim the token so concurrent requests cannot both redeem it.
  const claimed = await Redis.defaultClient.set(
    RedisPrefixHelper.getEmailSigninTokenKey(hash(token)),
    "1",
    "PX",
    Minute.ms * 10,
    "NX"
  );
  if (!claimed) {
    throw AuthenticationError("Token has already been used");
  }

  return user;
}

/**
 * Retrieves the user and new email address associated with an email update
 * token, validating the token's type and expiration.
 *
 * @param token the email update token to validate.
 * @param options find options passed when loading the user.
 * @returns the user and the new email address.
 * @throws AuthenticationError if the token is invalid or expired.
 */
export async function getDetailsForEmailUpdateToken(
  token: string,
  options: FindOptions<User> = {}
): Promise<{ user: User; email: string }> {
  const payload = getJWTPayload(token);

  if (payload.type !== "email-update") {
    throw AuthenticationError("Invalid token");
  }

  // check the token is within it's expiration time
  if (payload.createdAt) {
    if (new Date(payload.createdAt) < subMinutes(new Date(), 10)) {
      throw AuthenticationError("Expired token");
    }
  }

  const email = payload.email;
  const user = await User.findByPk(getUserId(payload), {
    rejectOnEmpty: true,
    ...options,
  });

  try {
    JWT.verify(token, user.jwtSecret);
  } catch (_err) {
    throw AuthenticationError("Invalid token");
  }

  return { user, email };
}

/**
 * Reads the user ID from an unverified token payload.
 *
 * @param payload the decoded token payload.
 * @returns the user ID.
 * @throws AuthenticationError if the ID is not a UUID.
 */
function getUserId(payload: JWT.JwtPayload): string {
  if (typeof payload.id !== "string" || !isUUID(payload.id)) {
    throw AuthenticationError("Invalid token");
  }
  return payload.id;
}
