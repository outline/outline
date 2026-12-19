import { setTimeout } from "node:timers/promises";
import { toError } from "@shared/utils/error";
import { InternalError } from "@server/errors";
import Logger from "@server/logging/Logger";
import fetch from "@server/utils/fetch";

export interface OIDCConfiguration {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  jwks_uri?: string;
  end_session_endpoint?: string;
  scopes_supported?: string[];
  response_types_supported?: string[];
  grant_types_supported?: string[];
  code_challenge_methods_supported?: string[];
}

export interface FetchOIDCConfigurationOptions {
  /** Number of times to retry after a failed attempt. */
  retries?: number;
  /** Delay in milliseconds before the first retry, doubled for each retry. */
  delay?: number;
}

/**
 * Fetches OIDC configuration from the well-known endpoint, with optional
 * retries and exponential backoff.
 *
 * @param issuerUrl the OIDC issuer URL.
 * @param options retry options.
 * @returns promise resolving to the OIDC configuration.
 * @throws if the configuration cannot be fetched after all attempts.
 */
export async function fetchOIDCConfiguration(
  issuerUrl: string,
  { retries = 0, delay = 2000 }: FetchOIDCConfigurationOptions = {}
): Promise<OIDCConfiguration> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await requestOIDCConfiguration(issuerUrl);
    } catch (error) {
      if (attempt >= retries) {
        throw error;
      }
      const wait = delay * 2 ** attempt;
      Logger.warn(`Failed to fetch OIDC configuration, retrying in ${wait}ms`, {
        attempt: attempt + 1,
        retries,
        error: toError(error).message,
      });
      await setTimeout(wait);
    }
  }
}

async function requestOIDCConfiguration(
  issuerUrl: string
): Promise<OIDCConfiguration> {
  const wellKnownPath = "/.well-known/openid-configuration";

  let wellKnownUrl: string;

  // If the issuer URL already includes the well-known path, use it as-is
  if (issuerUrl.includes(wellKnownPath)) {
    wellKnownUrl = issuerUrl;
  } else {
    // Properly append well-known path to the issuer URL path
    const url = new URL(issuerUrl);
    // If pathname doesn't end with slash, append the full wellKnownPath (with leading slash)
    if (!url.pathname.endsWith("/")) {
      url.pathname += wellKnownPath;
    } else {
      // If pathname ends with slash, append wellKnownPath without leading slash
      url.pathname += wellKnownPath.substring(1);
    }
    wellKnownUrl = url.toString();
  }

  Logger.info("plugins", `Fetching OIDC configuration from ${wellKnownUrl}`);

  const response = await fetch(wellKnownUrl, {
    method: "GET",
    headers: {
      Accept: "application/json",
    },
    timeout: 10000, // 10 second timeout
    allowPrivateIPAddress: true,
  });

  if (!response.ok) {
    throw new Error(
      `Failed to fetch OIDC configuration: ${response.status} ${response.statusText}`
    );
  }

  const config = (await response.json()) as OIDCConfiguration;

  // Validate required endpoints are present
  if (!config.authorization_endpoint) {
    throw InternalError("Missing authorization_endpoint in OIDC configuration");
  }
  if (!config.token_endpoint) {
    throw InternalError("Missing token_endpoint in OIDC configuration");
  }
  if (!config.userinfo_endpoint) {
    throw InternalError("Missing userinfo_endpoint in OIDC configuration");
  }

  Logger.info("plugins", "Successfully fetched OIDC configuration", {
    issuer: config.issuer,
    authorization_endpoint: config.authorization_endpoint,
    token_endpoint: config.token_endpoint,
    userinfo_endpoint: config.userinfo_endpoint,
  });

  return config;
}
