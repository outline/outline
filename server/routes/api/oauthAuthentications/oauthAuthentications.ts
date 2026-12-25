import Router from "@koa/router";
import { Op, QueryTypes } from "sequelize";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { OAuthAuthentication, OAuthAuthorizationCode } from "@server/models";
import { authorize } from "@server/policies";
import { presentPolicies } from "@server/presenters";
import presentOAuthAuthentication from "@server/presenters/oauthAuthentication";
import { sequelize } from "@server/storage/database";
import type { Context } from "@server/types";
import { AuthenticationType } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import pagination from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "oauthAuthentications.list",
  auth(),
  pagination(),
  validate(T.OAuthAuthenticationsListSchema),
  async (ctx: Context<T.OAuthAuthenticationsListReq>) => {
    const { user } = ctx.auth;

    const oauthAuthentications = await sequelize.query<OAuthAuthentication>(
      `
      SELECT DISTINCT ON (oa."oauthClientId", oa."scope", oa."resourceAccess")
        oa.*,
        oc.id AS "oauthClient.id",
        oc.name AS "oauthClient.name",
        oc."avatarUrl" AS "oauthClient.avatarUrl",
        oc."clientId" AS "oauthClient.clientId"
      FROM oauth_authentications oa
      INNER JOIN oauth_clients oc ON oc.id = oa."oauthClientId"
      WHERE oa."userId" = :userId
      AND oa."deletedAt" IS NULL
      ORDER BY oa."oauthClientId", oa."scope", oa."resourceAccess", oa."lastActiveAt", oa."createdAt" DESC
      LIMIT :limit OFFSET :offset
    `,
      {
        replacements: {
          userId: user.id,
          limit: ctx.state.pagination.limit,
          offset: ctx.state.pagination.offset,
        },
        type: QueryTypes.SELECT,
        nest: true,
      }
    );

    ctx.body = {
      pagination: { ...ctx.state.pagination },
      data: oauthAuthentications.map(presentOAuthAuthentication),
      policies: presentPolicies(user, oauthAuthentications),
    };
  }
);

router.post(
  "oauthAuthentications.delete",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth({ type: AuthenticationType.APP }),
  validate(T.OAuthAuthenticationsDeleteSchema),
  transaction(),
  async (ctx: Context<T.OAuthAuthenticationsDeleteReq>) => {
    const { user } = ctx.auth;
    const { oauthClientId, scope, resourceAccess } = ctx.input.body;
    const where = {
      userId: user.id,
      oauthClientId,
      ...(scope ? { scope } : {}),
      ...(resourceAccess === undefined
        ? {}
        : {
            resourceAccess: resourceAccess
              ? { [Op.eq]: resourceAccess }
              : { [Op.is]: null },
          }),
    };

    const oauthAuthentications = await OAuthAuthentication.findAll({
      where,
      transaction: ctx.transaction,
    });

    for (const oauthAuthentication of oauthAuthentications) {
      authorize(user, "delete", oauthAuthentication);
    }

    // Destroy by predicate rather than by instance, so that an authentication
    // created by a token refresh during this request is revoked too.
    await OAuthAuthentication.destroyWithCtx(ctx, { where });
    await OAuthAuthorizationCode.destroy({
      where,
      transaction: ctx.transaction,
    });

    ctx.body = {
      success: true,
    };
  }
);

export default router;
