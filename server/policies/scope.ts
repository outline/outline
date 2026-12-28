import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import { AuthorizationError } from "@server/errors";
import type { Context } from "@server/types";

/**
 * Returns whether the credential on the request is scoped to access an API
 * route. This is separate from the abilities of the user. Sessions that have no
 * scope, such as those from the app, can access every route.
 *
 * @param ctx the request context.
 * @param path the API route, for example "/api/documents.info".
 * @returns true if the scope of the credential covers the route.
 */
export function hasScope(ctx: Context, path: string): boolean {
  return AuthenticationHelper.canAccess(path, ctx.auth.scope ?? ["*"]);
}

/**
 * Asserts that the credential on the request is also scoped to access another
 * API route, for requests that expose content which that route guards. The scope
 * for the requested route itself is already checked by the `auth` middleware,
 * and `authorize` checks only the abilities of the user.
 *
 * @param ctx the request context.
 * @param path the API route, for example "/api/documents.info".
 * @throws {AuthorizationError} if the scope of the credential does not cover the route.
 */
export function authorizeScope(ctx: Context, path: string) {
  if (!hasScope(ctx, path)) {
    throw AuthorizationError("API key does not have access to this resource");
  }
}
