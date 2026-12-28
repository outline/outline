import { OAuthError } from "@node-oauth/oauth2-server";
import type { Next } from "koa";
import {
  ValidationError as SequelizeValidationError,
  EmptyResultError as SequelizeEmptyResultError,
} from "sequelize";
import { errToString } from "@shared/utils/error";
import Logger from "@server/logging/Logger";
import type { AppContext } from "@server/types";

interface OAuthErrorBody {
  error: string;
  error_description: string;
}

/** Extract the first numeric status-like property from an unknown error. */
function statusCodeFromError(err: unknown): number {
  if (err instanceof Error) {
    if ("status" in err && typeof err.status === "number") {
      return err.status;
    }
    if ("statusCode" in err && typeof err.statusCode === "number") {
      return err.statusCode;
    }
    if ("code" in err && typeof err.code === "number") {
      return err.code;
    }
  }
  return 500;
}

/**
 * To adhere to the OAuth 2.0 specification, errors from the /token and /authorize routes
 * follow the snake_case convention with `error` and `error_description` keys, rather than
 * our standard error format.
 */
export default function oauthErrorHandler() {
  return async function oauthErrorHandlerMiddleware(
    ctx: AppContext,
    next: Next
  ) {
    try {
      await next();
    } catch (err) {
      let status: number;
      let body: OAuthErrorBody;

      if (err instanceof SequelizeEmptyResultError) {
        status = 404;
        body = {
          error: "invalid_request",
          error_description: "Resource not found",
        };
      } else if (err instanceof SequelizeValidationError) {
        status = 400;
        body = {
          error: "invalid_request",
          error_description: err.errors[0].message,
        };
      } else {
        status = statusCodeFromError(err);
        // Map common HTTP status codes to OAuth error types
        let errorType = "server_error";
        if (err instanceof OAuthError && status < 500) {
          // Keep the library's error code, as clients act on it.
          errorType = err.name;
        } else if (
          err instanceof Error &&
          "id" in err &&
          err.id === "invalid_redirect_uri"
        ) {
          errorType = "invalid_redirect_uri";
        } else if (
          status === 401 ||
          (err instanceof Error &&
            "id" in err &&
            err.id === "invalid_client_metadata")
        ) {
          errorType = "invalid_client";
        } else if (status === 403) {
          errorType = "access_denied";
        } else if (status === 429) {
          // OAuth defines no rate limit code. This one means "try again later".
          errorType = "temporarily_unavailable";
        } else if (status >= 400 && status < 500) {
          errorType = "invalid_request";
        }

        body = {
          error: errorType,
          error_description: errToString(err),
        };
      }

      ctx.status = status;
      ctx.body = body;

      if (status < 500) {
        Logger.info("authentication", "OAuth request rejected", {
          path: ctx.path,
          status,
          ...body,
        });
      }
    }
  };
}
