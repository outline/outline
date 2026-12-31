import Router from "@koa/router";
import type { WhereOptions } from "sequelize";
import { Op } from "sequelize";
import {
  type IntegrationService,
  IntegrationType,
  UserCreatableIntegrationService,
  UserRole,
} from "@shared/types";
import { ValidationError } from "@server/errors";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import Integration from "@server/models/Integration";
import { authorize } from "@server/policies";
import { presentIntegration, presentPolicies } from "@server/presenters";
import type { Context } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import pagination, { stableOrder } from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "integrations.list",
  auth(),
  pagination(),
  validate(T.IntegrationsListSchema),
  async (ctx: Context<T.IntegrationsListReq>) => {
    const { direction, service, type, sort } = ctx.input.body;
    const { user } = ctx.auth;

    let where: WhereOptions<Integration> = {
      teamId: user.teamId,
    };
    if (type) {
      where = { ...where, type };
    }
    if (service) {
      where = { ...where, service };
    }

    // Linked account is special as these are user-specific, other integrations
    // are workspace-wide. Guests only receive embeds, which the editor needs.
    where = {
      ...where,
      [Op.or]: [
        { userId: user.id, type: IntegrationType.LinkedAccount },
        {
          type: user.isGuest
            ? IntegrationType.Embed
            : { [Op.not]: IntegrationType.LinkedAccount },
        },
      ],
    };

    const [integrations, total] = await Promise.all([
      Integration.findAll({
        where,
        order: stableOrder(sort, direction),
        offset: ctx.state.pagination.offset,
        limit: ctx.state.pagination.limit,
      }),
      Integration.count({
        where,
      }),
    ]);

    ctx.body = {
      pagination: { ...ctx.state.pagination, total },
      data: integrations.map((integration) =>
        presentIntegration(ctx, integration)
      ),
      policies: presentPolicies(user, integrations),
    };
  }
);

router.post(
  "integrations.create",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth({ role: UserRole.Admin }),
  validate(T.IntegrationsCreateSchema),
  transaction(),
  async (ctx: Context<T.IntegrationsCreateReq>) => {
    const { type, service, settings } = ctx.input.body;
    const { user } = ctx.auth;

    authorize(user, "createIntegration", user.team);

    const integration = await Integration.createWithCtx(ctx, {
      userId: user.id,
      teamId: user.teamId,
      service,
      settings,
      type,
    });

    ctx.body = {
      data: presentIntegration(ctx, integration),
      policies: presentPolicies(user, [integration]),
    };
  }
);

router.post(
  "integrations.info",
  auth(),
  validate(T.IntegrationsInfoSchema),
  async (ctx: Context<T.IntegrationsInfoReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;

    const integration = await Integration.findByPk(id, {
      rejectOnEmpty: true,
    });
    authorize(user, "read", integration);

    ctx.body = {
      data: presentIntegration(ctx, integration),
      policies: presentPolicies(user, [integration]),
    };
  }
);

router.post(
  "integrations.update",
  auth({ role: UserRole.Admin }),
  validate(T.IntegrationsUpdateSchema),
  transaction(),
  async (ctx: Context<T.IntegrationsUpdateReq>) => {
    const { id, events, settings } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const integration = await Integration.findByPk(id, {
      rejectOnEmpty: true,
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
    });
    authorize(user, "update", integration);

    if (events !== undefined && integration.type === IntegrationType.Post) {
      integration.events = events.filter((event: string) =>
        ["documents.update", "documents.publish"].includes(event)
      );
    }

    if (settings !== undefined) {
      // Other services store their settings when they are connected.
      if (
        !Object.values<IntegrationService>(
          UserCreatableIntegrationService
        ).includes(integration.service)
      ) {
        throw ValidationError(
          "The settings of this integration cannot be updated"
        );
      }

      integration.settings = settings;
    }

    await integration.saveWithCtx(ctx);

    ctx.body = {
      data: presentIntegration(ctx, integration),
      policies: presentPolicies(user, [integration]),
    };
  }
);

router.post(
  "integrations.delete",
  auth(),
  validate(T.IntegrationsDeleteSchema),
  transaction(),
  async (ctx: Context<T.IntegrationsDeleteReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const integration = await Integration.findByPk(id, {
      rejectOnEmpty: true,
      transaction,
      lock: transaction.LOCK.NO_KEY_UPDATE,
    });
    authorize(user, "delete", integration);

    await integration.destroyWithCtx(ctx);

    ctx.body = {
      success: true,
    };
  }
);

export default router;
