import Router from "@koa/router";
import { Op, Sequelize, type WhereOptions } from "sequelize";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { ApiKey, User } from "@server/models";
import { authorize, cannot } from "@server/policies";
import { presentApiKey } from "@server/presenters";
import type { Context } from "@server/types";
import { AuthenticationType } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import { QueryHelper } from "@server/storage/QueryHelper";
import pagination, {
  paginateQuery,
  stableOrder,
} from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "apiKeys.create",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth({
    type: AuthenticationType.APP,
  }),
  validate(T.APIKeysCreateSchema),
  transaction(),
  async (ctx: Context<T.APIKeysCreateReq>) => {
    const { name, scope, expiresAt } = ctx.input.body;
    const { user } = ctx.auth;

    authorize(user, "createApiKey", user.team);

    const apiKey = await ApiKey.createWithCtx(ctx, {
      name,
      userId: user.id,
      expiresAt,
      scope,
    });

    apiKey.user = user;

    ctx.body = {
      data: presentApiKey(apiKey),
    };
  }
);

router.post(
  "apiKeys.list",
  auth(),
  pagination(),
  validate(T.APIKeysListSchema),
  async (ctx: Context<T.APIKeysListReq>) => {
    const { userId, query, sort, direction } = ctx.input.body;
    const actor = ctx.auth.user;

    let userWhere: WhereOptions<User> = {
      teamId: actor.teamId,
    };

    if (cannot(actor, "listApiKeys", actor.team)) {
      userWhere = {
        ...userWhere,
        id: actor.id,
      };
    }

    if (userId) {
      const user = await User.findByPk(userId);
      authorize(actor, "listApiKeys", user);

      userWhere = {
        ...userWhere,
        id: userId,
      };
    }

    let where: WhereOptions<ApiKey> = {};

    if (query) {
      where = {
        ...where,
        [Op.and]: [
          Sequelize.literal(
            `unaccent(LOWER("apiKey"."name")) like unaccent(LOWER(:query))`
          ),
        ],
      };
    }

    const options = {
      where,
      replacements: { query: QueryHelper.likeContains(query ?? "") },
      include: [
        {
          model: User,
          required: true,
          where: userWhere,
        },
      ],
    };

    const { results: apiKeys, pagination } = await paginateQuery(
      ctx,
      (opts) =>
        ApiKey.findAll({
          ...options,
          order: stableOrder(sort, direction),
          ...opts,
        }),
      () => ApiKey.count(options)
    );

    ctx.body = {
      pagination,
      data: apiKeys.map(presentApiKey),
    };
  }
);

router.post(
  "apiKeys.delete",
  auth({
    type: AuthenticationType.APP,
  }),
  validate(T.APIKeysDeleteSchema),
  transaction(),
  async (ctx: Context<T.APIKeysDeleteReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const key = await ApiKey.scope("withUser").findByPk(id, {
      lock: {
        level: transaction.LOCK.UPDATE,
        of: ApiKey,
      },
      transaction,
    });
    authorize(user, "delete", key);

    await key.destroyWithCtx(ctx);

    ctx.body = {
      success: true,
    };
  }
);

export default router;
