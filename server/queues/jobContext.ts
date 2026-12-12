import { createContext } from "@server/context";
import type { SerializedContext } from "@server/context";
import { JobContextError } from "@server/errors";
import { User } from "@server/models";
import type { Context } from "@server/types";

/**
 * Rebuild a context from the serialized context of a queued job. Events
 * carry the same fields, so they can be passed directly. The acting user is
 * loaded when an `actorId` is present.
 *
 * @param context The serialized context to rebuild from.
 * @returns a promise that resolves to the rebuilt context.
 * @throws JobContextError if the actor named by the context does not exist.
 */
export async function createContextFromJob(
  context: SerializedContext
): Promise<Context> {
  const user = context.actorId
    ? await User.findByPk(context.actorId, { paranoid: false })
    : null;

  if (context.actorId && !user) {
    throw JobContextError(`Actor ${context.actorId} for job not found`);
  }

  return createContext({
    user: user ?? undefined,
    authType: context.authType,
    ip: context.ip,
  });
}
