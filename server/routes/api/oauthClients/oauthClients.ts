import Router from "@koa/router";
import { Op } from "sequelize";
import { UserRole } from "@shared/types";
import { NotFoundError, ValidationError } from "@server/errors";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { OAuthClient } from "@server/models";
import { authorize, can, hasScope } from "@server/policies";
import {
  presentPolicies,
  presentOAuthClient,
  presentPublishedOAuthClient,
} from "@server/presenters";
import type { Context } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import { ClientMetadataHelper } from "@server/utils/oauth/ClientMetadataHelper";
import { OAuthHelper } from "@server/utils/oauth/OAuthHelper";
import pagination from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "oauthClients.list",
  auth({ role: UserRole.Admin }),
  pagination(),
  validate(T.OAuthClientsListSchema),
  async (ctx: Context<T.OAuthClientsListReq>) => {
    const { user } = ctx.auth;
    const where = {
      teamId: user.teamId,
      createdById: {
        [Op.ne]: null,
      },
    };
    authorize(user, "listOAuthClients", user.team);

    const [oauthClients, total] = await Promise.all([
      OAuthClient.findAll({
        where,
        order: [["createdAt", "DESC"]],
        offset: ctx.state.pagination.offset,
        limit: ctx.state.pagination.limit,
      }),
      OAuthClient.count({ where }),
    ]);

    ctx.body = {
      pagination: { ...ctx.state.pagination, total },
      data: oauthClients.map((oauthClient) =>
        can(user, "update", oauthClient)
          ? presentOAuthClient(oauthClient, {
              includeSecret: hasScope(ctx, "/api/oauthClients.update"),
            })
          : presentPublishedOAuthClient(oauthClient)
      ),
      policies: presentPolicies(user, oauthClients),
    };
  }
);
router.post(
  "oauthClients.info",
  rateLimiter(RateLimiterStrategy.OneHundredPerHour),
  auth(),
  validate(T.OAuthClientsInfoSchema),
  async (ctx: Context<T.OAuthClientsInfoReq>) => {
    const { id, clientId, redirectUri } = ctx.input.body;
    const { user } = ctx.auth;

    const oauthClient = clientId
      ? await ClientMetadataHelper.findOrFetchByClientId(clientId, user.team)
      : await OAuthClient.findByPk(id);
    if (!oauthClient) {
      throw NotFoundError();
    }
    authorize(user, "read", oauthClient);

    if (
      redirectUri &&
      !OAuthHelper.isRegisteredRedirectUri(
        oauthClient.redirectUris,
        redirectUri
      )
    ) {
      throw ValidationError("redirect_uri is invalid");
    }

    const isInternalApp = oauthClient.teamId === user.teamId;
    const canUpdate = can(user, "update", oauthClient);

    ctx.body = {
      data: canUpdate
        ? presentOAuthClient(oauthClient, {
            includeSecret: hasScope(ctx, "/api/oauthClients.update"),
          })
        : presentPublishedOAuthClient(oauthClient),
      policies: isInternalApp ? presentPolicies(user, [oauthClient]) : [],
    };
  }
);

router.post(
  "oauthClients.create",
  rateLimiter(RateLimiterStrategy.FivePerHour),
  auth({ role: UserRole.Admin }),
  validate(T.OAuthClientsCreateSchema),
  transaction(),
  async (ctx: Context<T.OAuthClientsCreateReq>) => {
    const input = ctx.input.body;
    const { user } = ctx.auth;

    authorize(user, "createOAuthClient", user.team);

    const oauthClient = await OAuthClient.createWithCtx(ctx, {
      ...input,
      teamId: user.teamId,
      createdById: user.id,
    });

    ctx.body = {
      data: presentOAuthClient(oauthClient, { includeSecret: true }),
      policies: presentPolicies(user, [oauthClient]),
    };
  }
);

router.post(
  "oauthClients.update",
  auth({ role: UserRole.Admin }),
  validate(T.OAuthClientsUpdateSchema),
  transaction(),
  async (ctx: Context<T.OAuthClientsUpdateReq>) => {
    const { id, ...input } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const oauthClient = await OAuthClient.findByPk(id, {
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
      rejectOnEmpty: true,
    });
    authorize(user, "update", oauthClient);

    await oauthClient.updateWithCtx(ctx, input, {
      data: { name: input.name ?? oauthClient.name },
    });

    ctx.body = {
      data: presentOAuthClient(oauthClient, { includeSecret: true }),
      policies: presentPolicies(user, [oauthClient]),
    };
  }
);

router.post(
  "oauthClients.rotate_secret",
  rateLimiter(RateLimiterStrategy.FivePerHour),
  auth({ role: UserRole.Admin }),
  validate(T.OAuthClientsRotateSecretSchema),
  transaction(),
  async (ctx: Context<T.OAuthClientsRotateSecretReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const oauthClient = await OAuthClient.findByPk(id, {
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
      rejectOnEmpty: true,
    });
    authorize(user, "update", oauthClient);

    oauthClient.rotateClientSecret();
    await oauthClient.saveWithCtx(ctx, undefined, {
      data: { name: oauthClient.name, secretRotated: true },
    });

    ctx.body = {
      data: presentOAuthClient(oauthClient, { includeSecret: true }),
      policies: presentPolicies(user, [oauthClient]),
    };
  }
);

router.post(
  "oauthClients.delete",
  auth({ role: UserRole.Admin }),
  validate(T.OAuthClientsDeleteSchema),
  transaction(),
  async (ctx: Context<T.OAuthClientsDeleteReq>) => {
    const { id } = ctx.input.body as { id: string };
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const oauthClient = await OAuthClient.findByPk(id, {
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
      rejectOnEmpty: true,
    });
    authorize(user, "delete", oauthClient);

    await oauthClient.destroyWithCtx(ctx, {
      data: { name: oauthClient.name },
    });

    ctx.body = {
      success: true,
    };
  }
);

export default router;
