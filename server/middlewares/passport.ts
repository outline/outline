import passport from "@outlinewiki/koa-passport";
import {
  AuthorizationError,
  InternalOAuthError,
  TokenError,
} from "passport-oauth2";
import { Client } from "@shared/types";
import { parseDomain } from "@shared/utils/domains";
import env from "@server/env";
import { AuthenticationError } from "@server/errors";
import Logger from "@server/logging/Logger";
import { Team } from "@server/models";
import type { AuthenticationResult, AppContext } from "@server/types";
import { signIn } from "@server/utils/authentication";
import { parseState } from "@server/utils/passport";

/**
 * Validates that a host from the OAuth state is a trusted domain. For
 * cloud-hosted deployments, ensures the host is either a known subdomain of
 * the base domain or a registered custom domain.
 *
 * @param host the host to validate.
 * @returns the host if trusted, otherwise falls back to the base domain from env.URL.
 */
async function getValidatedHost(host: string): Promise<string> {
  if (!env.isCloudHosted) {
    return host;
  }

  const fallback = new URL(env.URL).host;

  if (!host) {
    return fallback;
  }

  const domain = parseDomain(host);

  // Subdomains of the base domain are trusted
  if (!domain.custom) {
    return domain.host;
  }

  // Custom domains must be registered to a team
  const team = await Team.findByDomain(domain.host);
  if (team) {
    return domain.host;
  }

  // Unrecognized host, fall back to the base app URL
  return fallback;
}

export default function createMiddleware(providerName: string) {
  return function passportMiddleware(ctx: AppContext) {
    return passport.authorize(
      providerName,
      {
        session: false,
      },
      async (err, user, result: AuthenticationResult) => {
        if (err) {
          const oauthError =
            err instanceof InternalOAuthError ? err.oauthError : undefined;
          const providerUnavailable = oauthError?.statusCode >= 500;

          // TokenError / AuthorizationError surface input problems reported by
          // the upstream OAuth provider (expired or already-redeemed codes,
          // access_denied, etc) and 5xx responses are provider outages. They
          // are not server bugs, so log at warn level and skip the error reporter.
          if (
            err instanceof TokenError ||
            err instanceof AuthorizationError ||
            providerUnavailable
          ) {
            Logger.warn(`OAuth error during authentication: ${err.message}`, {
              code: err.code,
              statusCode: oauthError?.statusCode,
            });
          } else if (oauthError instanceof Error) {
            Logger.error("Error during authentication", oauthError);
          } else {
            Logger.error("Error during authentication", err, { oauthError });
          }

          if (err.id) {
            const notice = err.id.replace(/_/g, "-");
            const redirectPath = err.redirectPath ?? "/";
            const hasQueryString = redirectPath?.includes("?");

            // Every authentication action is routed through the apex domain.
            // But when there is an error, we want to redirect the user on the
            // same domain or subdomain that they originated from (found in state).

            // get original host
            const stateString =
              typeof ctx.query.state === "string" ? ctx.query.state : undefined;
            const state = stateString ? parseState(stateString) : undefined;
            const oauthState = ctx.state.oauthState ?? state;

            // form a URL object with the err.redirectPath and replace the host
            const reqProtocol =
              oauthState?.client === Client.Desktop
                ? env.isDevelopment
                  ? "outline-dev"
                  : "outline"
                : ctx.protocol;

            const requestHost = await getValidatedHost(
              oauthState?.host ?? ctx.hostname
            );
            const url = new URL(
              env.isCloudHosted
                ? `${reqProtocol}://${requestHost}${redirectPath}`
                : `${env.URL}${redirectPath}`
            );

            return ctx.redirect(
              `${url.toString()}${hasQueryString ? "&" : "?"}notice=${notice}`
            );
          }

          if (providerUnavailable) {
            return ctx.redirect(
              `/?notice=provider-unavailable&provider=${encodeURIComponent(providerName)}`
            );
          }

          if (env.isDevelopment) {
            throw err;
          }

          return ctx.redirect(`/?notice=auth-error`);
        }

        // Passport.js may invoke this callback with err=null and user=null in
        // the event that error=access_denied is received from the OAuth server.
        // I'm not sure why this exception to the rule exists, but it does:
        // https://github.com/jaredhanson/passport-oauth2/blob/e20f26aad60ed54f0e7952928cbb64979ef8da2b/lib/strategy.js#L135
        if (!user && !result?.user) {
          Logger.error(
            "No user returned during authentication",
            AuthenticationError()
          );
          return ctx.redirect(`/?notice=auth-error`);
        }

        // Handle errors from Azure which come in the format: message, Trace ID,
        // Correlation ID, Timestamp in these two query string parameters.
        const { error, error_description } = ctx.request.query;

        if (error && error_description) {
          Logger.error(
            "Error from Azure during authentication",
            new Error(String(error_description))
          );
          // Display only the descriptive message to the user, log the rest
          const description = String(error_description).split("Trace ID")[0];
          return ctx.redirect(`/?notice=auth-error&description=${description}`);
        }

        if (result.user.isSuspended) {
          return ctx.redirect("/?notice=user-suspended");
        }

        await signIn(ctx, providerName, result);
      }
    )(ctx);
  };
}
