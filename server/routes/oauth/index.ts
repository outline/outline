import OAuth2Server, { InvalidClientError } from "@node-oauth/oauth2-server";
import Koa from "koa";
import bodyParser from "koa-body";
import Router from "@koa/router";
import { uniq } from "es-toolkit/compat";
import env from "@server/env";
import {
  InvalidRedirectUriError,
  ValidationError,
  NotFoundError,
} from "@server/errors";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import requestTracer from "@server/middlewares/requestTracer";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import {
  Collection,
  Document,
  OAuthAuthorizationCode,
  OAuthClient,
} from "@server/models";
import OAuthAuthentication from "@server/models/oauth/OAuthAuthentication";
import UploadOAuthClientLogoTask from "@server/queues/tasks/UploadOAuthClientLogoTask";
import { authorize } from "@server/policies";
import { presentDCRClient } from "@server/presenters/oauthClient";
import { afterCommit } from "@server/storage/transaction";
import type { Context } from "@server/types";
import { AuthenticationType } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import { TeamPreference, type ResourceAccessGrant } from "@shared/types";
import { ClientMetadataHelper } from "@server/utils/oauth/ClientMetadataHelper";
import { OAuthHelper } from "@server/utils/oauth/OAuthHelper";
import { OAuthInterface } from "@server/utils/oauth/OAuthInterface";
import { RequestHelper } from "@server/utils/RequestHelper";
import { getTeamFromContext } from "@server/utils/passport";
import oauthErrorHandler from "./middlewares/oauthErrorHandler";
import registrationAuth from "./middlewares/registrationAuth";
import * as T from "./schema";
import { verifyCSRFToken } from "@server/middlewares/csrf";
import Logger from "@server/logging/Logger";

const app = new Koa();
const router = new Router();
const oauth = new OAuth2Server({
  model: OAuthInterface,
  requireClientAuthentication: {
    // Allow public clients (those without a client secret) to refresh without a client secret.
    refresh_token: false,
  },
  // Always revoke the used refresh token and issue a new one, see:
  // https://www.rfc-editor.org/rfc/rfc6819#section-5.2.2.3
  alwaysIssueNewRefreshToken: true,
});

router.post(
  "/authorize",
  rateLimiter(RateLimiterStrategy.OneHundredPerHour),
  // Consent is given interactively, so only a session may authorize a client.
  // An API key or access token must never mint credentials for another client.
  auth({ type: AuthenticationType.APP }),
  async (ctx: Context) => {
    const { user } = ctx.auth;
    const body = RequestHelper.getBodyObject(ctx.request);
    const clientId = body.client_id;
    if (typeof clientId !== "string" || !clientId) {
      throw ValidationError("Missing client_id");
    }

    // Metadata document clients are fetched again here when the cached copy
    // has expired, so that the redirect URI check uses fresh data.
    const client = await ClientMetadataHelper.findOrFetchByClientId(
      clientId,
      user.team
    );
    authorize(user, "read", client);

    // Metadata document clients are public and cannot prove a loopback
    // redirect URI, so PKCE with S256 is required.
    if (
      client.isCIMD &&
      (!body.code_challenge ||
        typeof body.code_challenge_method !== "string" ||
        body.code_challenge_method.trim() !== "S256")
    ) {
      throw ValidationError("PKCE with code_challenge_method S256 is required");
    }

    const grantedAccess = await resolveResourceAccess(
      ctx,
      body.resource_access
    );

    // Note: These objects are mutated by the OAuth2Server library
    const request = new OAuth2Server.Request({
      headers: ctx.request.headers as Record<string, string>,
      method: ctx.request.method,
      query: ctx.request.query as Record<string, string>,
      body: ctx.request.body,
    });
    const response = new OAuth2Server.Response();

    const authorizationCode = await oauth.authorize(request, response, {
      // Require state to prevent CSRF attacks
      allowEmptyState: false,
      authorizationCodeLifetime:
        OAuthAuthorizationCode.authorizationCodeLifetime,
      authenticateHandler: {
        // Fetch the current user from the request, so the library knows
        // which user is authorizing the client.
        handle: async () => Object.assign(user, { grantedAccess }),
      },
    });

    // In the case of a redirect, the response will be always be a redirect
    // to the redirect_uri with the authorization code as a query parameter.
    if (response.status === 302 && response.headers?.location) {
      const location = response.headers.location;
      delete response.headers.location;
      ctx.set(response.headers);
      ctx.redirect(location);
      return;
    }

    ctx.body = { code: authorizationCode };
  }
);

router.post(
  "/token",
  validate(T.TokenSchema),
  rateLimiter(RateLimiterStrategy.OneHundredPerHour),
  async (ctx: Context<T.TokenReq>) => {
    const grantType = ctx.input.body.grant_type;
    const refreshToken = ctx.input.body.refresh_token;
    const clientId = ctx.input.body.client_id;
    const clientSecret = ctx.input.body.client_secret;

    // Only client_secret_post is advertised, but the library also reads HTTP
    // Basic credentials, so reject them to keep the checks below complete.
    if (/^\s*basic\b/i.test(ctx.request.get("authorization"))) {
      throw new InvalidClientError(
        "Unsupported client authentication method, send credentials in the request body"
      );
    }

    // The library does not require a client secret for the refresh_token grant
    // or for PKCE requests, so we enforce it here for confidential clients.
    if (!clientSecret) {
      if (grantType === "refresh_token" && !refreshToken) {
        throw ValidationError(
          "Missing refresh_token for refresh_token grant type"
        );
      }
      if (!clientId) {
        throw ValidationError("Missing client_id");
      }
      const client = await OAuthClient.findByClientId(clientId);
      if (!client) {
        throw new InvalidClientError("Invalid client_id");
      }
      if (client.clientType === "confidential") {
        throw new InvalidClientError(
          "Missing client_secret for confidential client"
        );
      }
    }

    // Note: These objects are mutated by the OAuth2Server library
    const request = new OAuth2Server.Request({
      headers: ctx.request.headers as Record<string, string>,
      method: ctx.request.method,
      query: ctx.request.query as Record<string, string>,
      body: ctx.request.body,
    });
    const response = new OAuth2Server.Response();
    const token = await oauth.token(request, response, {
      accessTokenLifetime: OAuthAuthentication.accessTokenLifetime,
      refreshTokenLifetime: OAuthAuthentication.refreshTokenLifetime,
    });

    if (response.headers) {
      ctx.set(response.headers);
    }

    ctx.body = {
      access_token: token.accessToken,
      refresh_token: token.refreshToken,
      // OAuth2 spec says that the expires_in should be in seconds.
      expires_in: token.accessTokenExpiresAt
        ? Math.round((token.accessTokenExpiresAt.getTime() - Date.now()) / 1000)
        : undefined,
      token_type: "Bearer",
      // OAuth2 spec says that the scope should be a space-separated list.
      scope: token.scope?.join(" "),
    };
  }
);

router.post(
  "/revoke",
  rateLimiter(RateLimiterStrategy.OneHundredPerHour),
  validate(T.TokenRevokeSchema),
  transaction(),
  async (ctx: Context<T.TokenRevokeReq>) => {
    const { token } = ctx.input.body;

    if (OAuthAuthentication.match(token)) {
      const accessToken = await OAuthAuthentication.findByAccessToken(token);
      await accessToken?.destroyWithCtx(ctx);
    }

    if (OAuthAuthentication.matchRefreshToken(token)) {
      const refreshToken = await OAuthAuthentication.findByRefreshToken(token);
      await refreshToken?.destroyWithCtx(ctx);
    }

    // https://datatracker.ietf.org/doc/html/rfc7009#section-2.2
    // Note: invalid tokens do not cause an error response since the client
    // cannot handle such an error in a reasonable way
    ctx.body = {
      success: true,
    };
  }
);

router.post(
  "/register",
  validate(T.RegisterSchema),
  rateLimiter(RateLimiterStrategy.FivePerHour),
  transaction(),
  async (ctx: Context<T.RegisterReq>) => {
    if (env.OAUTH_DISABLE_DCR) {
      throw NotFoundError();
    }

    const {
      client_name,
      redirect_uris,
      token_endpoint_auth_method,
      client_uri,
      logo_uri,
      contacts,
    } = ctx.input.body;

    assertValidRedirectUris(redirect_uris);

    const team = await getTeamFromContext(ctx, {
      includeOAuthState: false,
    });
    if (!team) {
      throw NotFoundError();
    }
    if (!team.getPreference(TeamPreference.MCP)) {
      throw NotFoundError();
    }

    const clientType = OAuthHelper.clientTypeForAuthMethod(
      token_endpoint_auth_method
    );

    const client = await OAuthClient.createWithCtx(ctx, {
      // RFC 7591 makes client_name optional; fall back to a generic label so
      // dynamic-registration clients that omit it still register cleanly.
      name: client_name ?? "Untitled application",
      redirectUris: redirect_uris,
      clientType,
      developerUrl: client_uri ?? null,
      published: false,
      teamId: team.id,
      createdById: null,
    });

    // The logo is copied to file storage in the background, so the consent
    // screen never loads it from a host that the client controls.
    if (logo_uri) {
      await afterCommit(ctx.transaction, () =>
        new UploadOAuthClientLogoTask().scheduleOptional({
          oauthClientId: client.id,
          logoUrl: logo_uri,
        })
      );
    }

    Logger.info("authentication", "OAuth client registered", {
      clientId: client.clientId,
      redirectUris: client.redirectUris,
      teamId: team.id,
      contacts,
    });

    ctx.status = 201;
    ctx.body = presentDCRClient(team.url, client, {
      includeRegistrationAccessToken: true,
      includeCredentials: true,
    });
  }
);

router.get("/register/:clientId", registrationAuth(), async (ctx) => {
  const client = ctx.state.oauthClient as OAuthClient;
  const team = await client.$get("team");
  if (!team) {
    throw NotFoundError();
  }

  ctx.body = presentDCRClient(team.url, client, {
    includeRegistrationAccessToken: false,
  });
});

router.put(
  "/register/:clientId",
  rateLimiter(RateLimiterStrategy.TenPerHour),
  validate(T.RegisterUpdateSchema),
  transaction(),
  registrationAuth(),
  async (ctx: Context<T.RegisterUpdateReq>) => {
    const client = ctx.state.oauthClient as OAuthClient;
    const { client_name, redirect_uris, client_uri, logo_uri } = ctx.input.body;
    assertValidRedirectUris(redirect_uris);

    const team = await client.$get("team", {
      transaction: ctx.transaction,
    });
    if (!team) {
      throw NotFoundError();
    }

    client.name = client_name;
    client.redirectUris = redirect_uris;
    client.developerUrl = client_uri ?? null;
    if (!logo_uri) {
      client.avatarUrl = null;
    }

    // Rotate registration access token per RFC 7592 recommendation
    client.rotateRegistrationAccessToken();
    await client.saveWithCtx(ctx);

    // The stored logo is kept until the background task replaces it.
    if (logo_uri) {
      await afterCommit(ctx.transaction, () =>
        new UploadOAuthClientLogoTask().scheduleOptional({
          oauthClientId: client.id,
          logoUrl: logo_uri,
        })
      );
    }

    ctx.body = presentDCRClient(team.url, client, {
      includeRegistrationAccessToken: true,
      includeCredentials: false,
    });
  }
);

router.delete(
  "/register/:clientId",
  rateLimiter(RateLimiterStrategy.TenPerHour),
  transaction(),
  registrationAuth(),
  async (ctx: Context) => {
    const client = ctx.state.oauthClient as OAuthClient;
    await client.destroyWithCtx(ctx);
    ctx.status = 204;
    ctx.body = "";
  }
);

/**
 * Parses the resources chosen on the consent screen, and ensures that the user
 * can read each of them.
 *
 * @param ctx - the request context with the authorizing user.
 * @param value - the value of the form field, absent when access is not limited.
 * @returns the granted resources, or null when access is not limited.
 * @throws ValidationError if the value is not valid, so that a malformed choice
 * never results in full access.
 */
async function resolveResourceAccess(
  ctx: Context,
  value: unknown
): Promise<ResourceAccessGrant | null> {
  if (value === undefined) {
    return null;
  }

  if (typeof value !== "string") {
    throw ValidationError("Invalid resource_access");
  }

  let input: unknown;
  try {
    input = JSON.parse(value);
  } catch {
    throw ValidationError("Invalid resource_access");
  }

  const result = T.ResourceAccessSchema.safeParse(input);
  if (!result.success) {
    throw ValidationError("Invalid resource_access");
  }

  // Sorted, so that grants of the same resources are equal in the database.
  const collectionIds = uniq(result.data.collectionIds).sort();
  const documentIds = uniq(result.data.documentIds).sort();
  const [collections, documents] = await Promise.all([
    Collection.countWithCtx(ctx, { where: { id: collectionIds } }),
    Document.countWithCtx(ctx, { where: { id: documentIds } }),
  ]);
  if (
    collections !== collectionIds.length ||
    documents !== documentIds.length
  ) {
    throw ValidationError(
      "One or more of the selected documents or collections could not be found"
    );
  }

  return { collectionIds, documentIds };
}

/**
 * Ensures that every redirect URI in a client registration request is valid.
 *
 * @param redirectUris - the redirect URIs to validate.
 * @throws InvalidRedirectUriError if a redirect URI is not valid.
 */
function assertValidRedirectUris(redirectUris: string[]) {
  const invalid = redirectUris.find(
    (uri) => !OAuthHelper.isValidRedirectUri(uri)
  );
  if (invalid !== undefined) {
    throw InvalidRedirectUriError(`Invalid redirect URI: ${invalid}`);
  }
}

app.use(requestTracer());
app.use(oauthErrorHandler());
app.use(bodyParser());
app.use(verifyCSRFToken());
app.use(router.routes());

export default app;
