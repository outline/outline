import type { Transaction } from "sequelize";
import type { User } from "@server/models";
import type { AppContext, Authentication, Context } from "@server/types";
import { AuthenticationType } from "@server/types";

/** The fields of a context that model hooks read from query options. */
export interface HookContextFields {
  /** The authentication for the actor performing the mutation. */
  auth: Authentication;
  /** The transaction the mutation runs in. */
  transaction?: Transaction;
  /** The IP address of the actor. */
  ip?: string;
}

/**
 * The parts of a context that survive being placed on a queue.
 */
export interface SerializedContext {
  actorId?: string;
  ip?: string | null;
  authType?: AuthenticationType | null;
}

/**
 * Factory to create a new context.
 *
 * @param options.user the actor for the context.
 * @param options.authType the type of authentication used by the actor.
 * @param options.ip the IP address of the actor, defaults to the last active IP.
 * @param options.transaction the transaction for database mutations.
 * @returns the context.
 */
export function createContext({
  user,
  authType = AuthenticationType.APP,
  ip,
  transaction,
}: {
  user?: User;
  authType?: AuthenticationType | null;
  ip?: string | null;
  transaction?: Transaction;
}) {
  return {
    auth: { user, type: authType },
    ip: ip ?? user?.lastActiveIp,
    transaction,
  } as Context;
}

/**
 * Derives a context from an existing one that acts as the given user.
 *
 * @param ctx the context to derive from.
 * @param user the actor for the new context.
 * @returns the derived context.
 */
export function withUser(ctx: AppContext | Context, user?: User) {
  return createContext({
    user,
    authType: ctx.auth?.type,
    ip: ctx.ip,
    transaction: ctx.transaction,
  });
}

/**
 * Derives a context from an existing one that runs in the given transaction.
 *
 * @param ctx the context to derive from.
 * @param transaction the transaction for the new context.
 * @returns the derived context.
 */
export function withTransaction(ctx: Context, transaction: Transaction) {
  return { auth: ctx.auth, ip: ctx.ip, transaction } as Context;
}

/**
 * Extracts the fields that model hooks read from a context, for use as query options.
 *
 * @param ctx the context to read from.
 * @returns the hook context fields.
 */
export function toHookContext(ctx: Context): HookContextFields {
  return {
    auth: ctx.auth,
    transaction: ctx.transaction,
    ip: ctx.ip,
  };
}

/**
 * Reduce a context to the fields that can be serialized onto a queue.
 *
 * @param ctx The context to serialize.
 * @returns the serialized context.
 */
export function serializeContext(ctx: Context): SerializedContext {
  // Routes without auth middleware, such as inbound webhooks, have no auth.
  const auth: Partial<Authentication> | undefined = ctx.auth;
  return {
    actorId: auth?.user?.id,
    ip: ctx.ip,
    authType: auth?.type,
  };
}

/**
 * Derive a serialized context from the props of a task job queued before
 * tasks carried a context of their own. Event-shaped props and props with an
 * `actorId` yield an actor; anything else yields an anonymous context.
 *
 * TODO: Remove once no jobs queued before the context-aware task format
 * remain, one release after it ships.
 *
 * @param props The props of the legacy job.
 * @returns the serialized context derived from the props.
 */
export function legacySerializedContext(props: object): SerializedContext {
  return {
    actorId:
      "actorId" in props && typeof props.actorId === "string"
        ? props.actorId
        : undefined,
    ip: "ip" in props && typeof props.ip === "string" ? props.ip : undefined,
    authType:
      "authType" in props && isAuthenticationType(props.authType)
        ? props.authType
        : undefined,
  };
}

function isAuthenticationType(value: unknown): value is AuthenticationType {
  return Object.values<unknown>(AuthenticationType).includes(value);
}
