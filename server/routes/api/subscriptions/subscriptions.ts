import Router from "@koa/router";
import type { WhereOptions } from "sequelize";
import { Transaction } from "sequelize";
import { QueryNotices, SubscriptionType } from "@shared/types";
import subscriptionCreator from "@server/commands/subscriptionCreator";
import { createContext } from "@server/context";
import env from "@server/env";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { Subscription, Document, User, Collection } from "@server/models";
import SubscriptionHelper from "@server/models/helpers/SubscriptionHelper";
import { authorize } from "@server/policies";
import { presentSubscription } from "@server/presenters";
import type { Context } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import { safeEqual } from "@server/utils/crypto";
import pagination from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "subscriptions.list",
  auth(),
  pagination(),
  validate(T.SubscriptionsListSchema),
  async (ctx: Context<T.SubscriptionsListReq>) => {
    const { user } = ctx.auth;
    const { event, collectionId, documentId } = ctx.input.body;

    const where: WhereOptions<Subscription> = {
      userId: user.id,
      event,
    };

    if (collectionId) {
      const collection = await Collection.findByPk(collectionId, {
        userId: user.id,
        transaction: ctx.transaction,
      });
      authorize(user, "read", collection);

      where.collectionId = collection.id;
    } else {
      // documentId will be available here
      const document = await Document.findByPk(documentId!, {
        userId: user.id,
        includeContent: false,
      });
      authorize(user, "read", document);

      where.documentId = document.id;
    }

    const subscriptions = await Subscription.findAll({
      where,
      order: [["createdAt", "DESC"]],
      offset: ctx.state.pagination.offset,
      limit: ctx.state.pagination.limit,
    });

    ctx.body = {
      pagination: ctx.state.pagination,
      data: subscriptions.map(presentSubscription),
    };
  }
);

router.post(
  "subscriptions.info",
  auth(),
  validate(T.SubscriptionsInfoSchema),
  async (ctx: Context<T.SubscriptionsInfoReq>) => {
    const { user } = ctx.auth;
    const { event, collectionId, documentId } = ctx.input.body;

    const where: WhereOptions<Subscription> = {
      userId: user.id,
      event,
    };

    if (collectionId) {
      const collection = await Collection.findByPk(collectionId, {
        userId: user.id,
      });
      authorize(user, "read", collection);

      where.collectionId = collection.id;
    } else {
      // documentId will be available here
      const document = await Document.findByPk(documentId!, {
        userId: user.id,
        includeContent: false,
      });
      authorize(user, "read", document);

      where.documentId = document.id;
    }

    // There can be only one subscription with these props.
    const subscription = await Subscription.findOne({
      where,
    });

    if (!subscription) {
      ctx.response.status = 204;
      return;
    }

    ctx.body = {
      data: presentSubscription(subscription),
    };
  }
);

router.post(
  "subscriptions.create",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.SubscriptionsCreateSchema),
  transaction(),
  async (ctx: Context<T.SubscriptionsCreateReq>) => {
    const { user } = ctx.auth;
    const { event, collectionId, documentId } = ctx.input.body;

    let document: Document | null = null;
    let collection: Collection | null = null;

    if (documentId) {
      document = await Document.findByPk(documentId, {
        userId: user.id,
      });

      authorize(user, "subscribe", document);
    }

    if (collectionId) {
      collection = await Collection.findByPk(collectionId, {
        userId: user.id,
      });

      authorize(user, "subscribe", collection);
    }

    const subscription = await subscriptionCreator({
      ctx,
      documentId: document?.id,
      collectionId: collection?.id,
      event,
    });

    ctx.body = {
      data: presentSubscription(subscription),
    };
  }
);

router.get(
  "subscriptions.delete",
  validate(T.SubscriptionsDeleteTokenSchema),
  rateLimiter(RateLimiterStrategy.FivePerMinute),
  transaction(),
  async (ctx: Context<T.SubscriptionsDeleteTokenReq>) => {
    const { transaction } = ctx;
    const { follow, userId, documentId, collectionId, token } = ctx.input.query;

    // The link in the email does not include the follow query param, this
    // is to help prevent anti-virus, and email clients from pre-fetching the link
    if (!follow) {
      return ctx.redirectOnClient(ctx.request.href + "&follow=true");
    }

    const modelId = documentId ?? collectionId ?? "";
    const target = documentId ? { documentId } : { collectionId: modelId };
    const unsubscribeToken = SubscriptionHelper.unsubscribeToken(
      userId,
      modelId
    );

    if (!safeEqual(unsubscribeToken, token)) {
      ctx.redirect(`${env.URL}?notice=invalid-auth`);
      return;
    }

    const user = await User.scope("withTeam").findByPk(userId, {
      rejectOnEmpty: true,
      transaction,
    });

    // Always record a fresh opt-out, also when no active subscription exists.
    const subscription = await Subscription.findOne({
      where: {
        userId,
        ...target,
        event: SubscriptionType.Document,
      },
      paranoid: false,
      lock: Transaction.LOCK.UPDATE,
      transaction,
    });

    if (!subscription) {
      await Subscription.create(
        {
          userId,
          ...target,
          event: SubscriptionType.Document,
          deletedAt: new Date(),
        },
        { transaction }
      );
    } else if (subscription.deletedAt) {
      await Subscription.update(
        { deletedAt: new Date() },
        {
          where: { id: subscription.id },
          paranoid: false,
          transaction,
        }
      );
    } else {
      authorize(user, "delete", subscription);
      await subscription.destroyWithCtx(
        createContext({
          user,
          ip: ctx.request.ip,
          transaction,
        })
      );
    }

    const notice = documentId
      ? QueryNotices.UnsubscribeDocument
      : QueryNotices.UnsubscribeCollection;
    ctx.redirect(`${user.team.url}/home?notice=${notice}`);
  }
);

router.post(
  "subscriptions.delete",
  auth(),
  validate(T.SubscriptionsDeleteSchema),
  transaction(),
  async (ctx: Context<T.SubscriptionsDeleteReq>) => {
    const { transaction } = ctx;
    const { user } = ctx.auth;
    const { id } = ctx.input.body;

    const subscription = await Subscription.findByPk(id, {
      rejectOnEmpty: true,
      transaction,
    });

    authorize(user, "delete", subscription);

    await subscription.destroyWithCtx(ctx);

    ctx.body = {
      success: true,
    };
  }
);

export default router;
