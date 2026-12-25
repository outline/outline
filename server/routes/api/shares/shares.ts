import Router from "@koa/router";
import type { FindOptions, WhereAttributeHash, WhereOptions } from "sequelize";
import { Op } from "sequelize";
import { randomString } from "@shared/random";
import { errToId } from "@shared/utils/error";
import { QueryNotices, TeamPreference } from "@shared/types";
import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import {
  AuthenticationError,
  AuthorizationError,
  InvalidRequestError,
  NotFoundError,
} from "@server/errors";
import ShareSubscriptionConfirmEmail from "@server/emails/templates/ShareSubscriptionConfirmEmail";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import {
  Document,
  User,
  Share,
  Team,
  Collection,
  ShareSubscription,
} from "@server/models";
import ShareSubscriptionHelper from "@server/models/helpers/ShareSubscriptionHelper";
import { authorize, cannot } from "@server/policies";
import {
  presentShare,
  presentPolicies,
  presentPublicTeam,
  presentCollection,
  presentDocument,
} from "@server/presenters";
import type { Context } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import { getTeamFromContext } from "@server/utils/passport";
import { QueryHelper } from "@server/storage/QueryHelper";
import { navigationNodeToSitemap } from "@server/utils/sitemap";
import pagination, { stableOrder } from "../middlewares/pagination";
import * as T from "./schema";
import {
  loadPublicShare,
  loadShareWithParent,
} from "@server/commands/shareLoader";
import shareDomains from "@server/middlewares/shareDomains";
import env from "@server/env";
import { safeEqual } from "@server/utils/crypto";

const router = new Router();

router.post(
  "shares.info",
  rateLimiter(RateLimiterStrategy.OneHundredPerMinute),
  auth({ optional: true }),
  validate(T.SharesInfoSchema),
  async (ctx: Context<T.SharesInfoReq>) => {
    const { id, collectionId, documentId } = ctx.input.body;
    const { user } = ctx.auth;

    // only public link loads will send "id".
    if (id) {
      const teamFromCtx = await getTeamFromContext(ctx, {
        includeOAuthState: false,
      });
      let { share, sharedTree, collection, document } = await loadPublicShare({
        id,
        collectionId,
        documentId,
        teamId: teamFromCtx?.id,
      });

      // reload with membership scope if user is authenticated
      if (user) {
        [collection, document] = await Promise.all([
          collection
            ? Collection.unsafeFindByPk(collection.id, { userId: user.id })
            : null,
          document
            ? Document.unsafeFindByPk(document.id, { userId: user.id })
            : null,
        ]);
      }

      const team = teamFromCtx?.id === share.teamId ? teamFromCtx : share.team;

      const [serializedCollection, serializedDocument] = await Promise.all([
        collection
          ? presentCollection(ctx, collection, {
              isPublic: cannot(user, "read", collection),
              shareId: share.id,
              includeUpdatedAt: share.showLastUpdated,
            })
          : Promise.resolve(null),
        document
          ? presentDocument(ctx, document, {
              isPublic: cannot(user, "read", document),
              shareId: share.id,
              includeUpdatedAt: share.showLastUpdated,
            })
          : Promise.resolve(null),
      ]);
      const serializedTeam = presentPublicTeam(
        team,
        !!team.getPreference(TeamPreference.PublicBranding)
      );

      ctx.body = {
        data: {
          shares: [
            presentShare(share, {
              isAdmin: !!user?.isAdmin && user.teamId === share.teamId,
              isPublic: cannot(user, "read", share),
            }),
          ],
          sharedTree,
          team: serializedTeam,
          collection: serializedCollection,
          document: serializedDocument,
        },
        policies: presentPolicies(user, [share]),
      };
      return;
    }

    // load share with parent for displaying in the share popovers.

    if (!user) {
      throw AuthenticationError("Authentication required");
    }

    try {
      const { share, parentShare } = await loadShareWithParent({
        collectionId,
        documentId,
        user,
      });

      const shares = [share, parentShare].filter(Boolean) as Share[];
      if (!shares.length) {
        throw NotFoundError();
      }

      ctx.body = {
        data: {
          shares: shares.map((s) =>
            presentShare(s, { isAdmin: user.isAdmin ?? false })
          ),
        },
        policies: presentPolicies(user, shares),
      };
    } catch (err) {
      if (errToId(err) === "not_found") {
        ctx.response.status = 204;
        return;
      }
      throw err;
    }
  }
);

router.post(
  "shares.list",
  auth(),
  pagination(),
  validate(T.SharesListSchema),
  async (ctx: Context<T.SharesListReq>) => {
    const { sort, direction, query } = ctx.input.body;
    const { user } = ctx.auth;
    authorize(user, "listShares", user.team);
    const [collectionIncludeWhere, accessibleWhere, collectionIds] =
      await Promise.all([
        Collection.accessibleWhere(user),
        Document.accessibleWhere(user),
        // oxlint-disable-next-line access/no-direct-collection-ids -- Admins list the shares of drafts in these collections.
        Collection.accessibleIds(user),
      ]);

    // The includes only join collections and documents that pass these conditions.
    const collectionWhere: WhereAttributeHash<Share> = {
      "$collection.teamId$": user.teamId,
    };

    const documentIncludeWhere: WhereOptions<Document> =
      user.isAdmin && !user.resourceAccess
        ? // Admins also see the shares of other users' drafts.
          {
            [Op.or]: [
              accessibleWhere,
              { collectionId: { [Op.is]: null } },
              { collectionId: collectionIds, publishedAt: { [Op.is]: null } },
            ],
          }
        : accessibleWhere;

    const documentWhere: WhereAttributeHash<Share> = {
      "$document.teamId$": user.teamId,
    };

    if (query) {
      collectionWhere["$collection.name$"] = {
        [Op.iLike]: QueryHelper.likeContains(query),
      };
      documentWhere["$document.title$"] = {
        [Op.iLike]: QueryHelper.likeContains(query),
      };
    }

    const shareWhere: WhereOptions<Share> = {
      teamId: user.teamId,
      userId: user.id,
      published: true,
      revokedAt: {
        [Op.is]: null,
      },
    };

    if (user.isAdmin) {
      delete shareWhere.userId;
    }

    const options: FindOptions = {
      where: {
        ...shareWhere,
        [Op.or]: [collectionWhere, documentWhere],
      },
      include: [
        {
          model: Collection.scope({
            method: ["withMembership", user.id],
          }),
          where: collectionIncludeWhere,
          as: "collection",
          required: false,
        },
        {
          // Memberships are needed to compute the share policies.
          model: Document.scope([
            "withDrafts",
            "withoutContent",
            { method: ["withMembership", user.id] },
          ]),
          where: documentIncludeWhere,
          required: false,
          paranoid: true,
          as: "document",
        },
        {
          model: User,
          required: false,
          as: "user",
        },
        {
          model: Team,
          required: true,
          as: "team",
        },
      ],
      subQuery: false,
    };

    const [shares, total] = await Promise.all([
      Share.unscoped().findAll({
        ...options,
        order: stableOrder(sort, direction),
        offset: ctx.state.pagination.offset,
        limit: ctx.state.pagination.limit,
      }),
      Share.count(options),
    ]);

    ctx.body = {
      pagination: { ...ctx.state.pagination, total },
      data: shares.map((share) =>
        presentShare(share, { isAdmin: user.isAdmin })
      ),
      policies: presentPolicies(user, shares),
    };
  }
);

router.post(
  "shares.create",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.SharesCreateSchema),
  transaction(),
  async (ctx: Context<T.SharesCreateReq>) => {
    const {
      collectionId,
      documentId,
      published,
      urlId,
      includeChildDocuments,
      allowIndexing,
      allowSubscriptions,
      showLastUpdated,
      showTOC,
      expiresAt,
    } = ctx.input.body;
    const { user } = ctx.auth;
    authorize(user, "createShare", user.team);

    const collection = collectionId
      ? await Collection.findByPkWithCtx(ctx, collectionId)
      : null;
    const document = documentId
      ? await Document.findByPkWithCtx(ctx, documentId)
      : null;

    if (documentId && !document) {
      throw NotFoundError();
    }
    if (collectionId && !collection) {
      throw NotFoundError();
    }

    authorizeShareScope(ctx, !!collection);

    if (document) {
      authorize(user, "read", document);
    }
    if (collection) {
      authorize(user, "read", collection);
    }

    const [share, created] = await Share.findOrCreateWithCtx(ctx, {
      where: {
        collectionId: collection?.id ?? null,
        documentId: document?.id ?? null,
        teamId: user.teamId,
        revokedAt: null,
      },
      defaults: {
        userId: user.id,
        published,
        includeChildDocuments: published || includeChildDocuments,
        allowIndexing,
        allowSubscriptions,
        showLastUpdated,
        showTOC,
        expiresAt:
          expiresAt === undefined ? user.team.defaultShareExpiresAt : expiresAt,
        urlId,
      },
    });

    share.team = user.team;
    share.collection = collection;
    share.document = document;

    // Defaults only apply to new rows, so publish an existing share explicitly.
    if (!created && published && !share.published) {
      authorize(user, "share", user.team);
      authorize(user, "update", share);
      share.published = true;
      share.includeChildDocuments = true;
      if (expiresAt !== undefined) {
        share.expiresAt = expiresAt;
      }
      await share.saveWithCtx(ctx);
    }

    if (share.published) {
      authorize(user, "share", user.team);
      if (document) {
        authorize(user, "share", document);
      }
      if (collection) {
        authorize(user, "share", collection);
      }
    }

    // An existing share already loads its creator through the default scope.
    if (created) {
      share.user = user;
    }

    ctx.body = {
      data: presentShare(share),
      policies: presentPolicies(user, [share]),
    };
  }
);

router.post(
  "shares.update",
  auth(),
  validate(T.SharesUpdateSchema),
  transaction(),
  async (ctx: Context<T.SharesUpdateReq>) => {
    const {
      id,
      includeChildDocuments,
      published,
      urlId,
      allowIndexing,
      allowSubscriptions,
      showLastUpdated,
      showTOC,
      expiresAt,
      title,
      iconUrl,
    } = ctx.input.body;

    const { user } = ctx.auth;
    authorize(user, "share", user.team);

    // fetch the share with document and collection.
    const share = await Share.scope({
      method: ["withCollectionPermissions", user.id],
    }).findByPk(id);

    authorize(user, "update", share);
    authorizeShareScope(ctx, !!share.collectionId);

    // Publishing a share includes child documents unless specified otherwise.
    if (published) {
      share.includeChildDocuments = true;
    }

    share.fill({
      published,
      includeChildDocuments,
      urlId,
      allowIndexing,
      allowSubscriptions,
      showLastUpdated,
      showTOC,
      expiresAt,
      title: title === "" ? null : title,
      iconUrl: iconUrl === "" ? null : iconUrl,
    });

    await share.saveWithCtx(ctx);

    ctx.body = {
      data: presentShare(share, { isAdmin: user.isAdmin }),
      policies: presentPolicies(user, [share]),
    };
  }
);

router.post(
  "shares.revoke",
  auth(),
  validate(T.SharesRevokeSchema),
  transaction(),
  async (ctx: Context<T.SharesRevokeReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    const share = await Share.scope({
      method: ["withCollectionPermissions", user.id],
    }).findByPk(id);

    if (!share?.collection && !share?.document) {
      throw NotFoundError();
    }

    authorize(user, "revoke", share);

    await share.revoke(ctx);

    ctx.body = {
      success: true,
    };
  }
);

router.get(
  "shares.sitemap",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  shareDomains(),
  validate(T.SharesSitemapSchema),
  async (ctx: Context<T.SharesSitemapReq>) => {
    const { id } = ctx.input.query;
    const team = await getTeamFromContext(ctx, { includeOAuthState: false });

    const { share, sharedTree } = await loadPublicShare({
      id,
      teamId: team?.id,
    });

    if (!share.allowIndexing) {
      ctx.status = 404;
      return;
    }

    const baseUrl = share.domain
      ? `https://${share.domain}`
      : `${share.team.url ?? process.env.URL}/s/${id}`;

    ctx.set("Content-Type", "application/xml");
    ctx.body = navigationNodeToSitemap(sharedTree, baseUrl);
  }
);

router.post(
  "shares.subscribe",
  rateLimiter(RateLimiterStrategy.TenPerHour),
  validate(T.SharesSubscribeSchema),
  transaction(),
  async (ctx: Context<T.SharesSubscribeReq>) => {
    if (!env.EMAIL_ENABLED) {
      throw InvalidRequestError("Email is not configured");
    }

    const { shareId, documentId, email } = ctx.input.body;
    const { transaction } = ctx;
    const team = await getTeamFromContext(ctx, { includeOAuthState: false });

    // Validate the share exists and is published
    const { share, document } = await loadPublicShare({
      id: shareId,
      documentId,
      teamId: team?.id,
    });

    if (!share.allowSubscriptions) {
      throw InvalidRequestError("Subscriptions are not enabled for this share");
    }

    const emailFingerprint = ShareSubscription.normalizeEmailFingerprint(email);

    const existing = await ShareSubscription.findOne({
      where: { shareId: share.id, documentId, emailFingerprint },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    let subscription: ShareSubscription;

    if (existing) {
      // Already confirmed and active — return success silently
      if (existing.isConfirmed && !existing.isUnsubscribed) {
        ctx.body = { success: true };
        return;
      }

      // Unsubscribed — allow re-subscribe with new confirmation
      if (existing.isUnsubscribed) {
        existing.unsubscribedAt = null;
        existing.confirmedAt = null;
        existing.lastNotifiedAt = null;
        existing.secret = randomString(32);
        existing.email = email;
        await existing.save({ transaction });
      } else if (!existing.canResendConfirmation) {
        // Confirmation was sent recently, not yet confirmed — don't spam
        ctx.body = { success: true };
        return;
      } else {
        // Expired or stale unconfirmed — regenerate
        existing.secret = randomString(32);
        existing.email = email;
        await existing.save({ transaction });
      }

      subscription = existing;
    } else {
      subscription = await ShareSubscription.create(
        {
          shareId: share.id,
          documentId,
          email,
          emailFingerprint,
          secret: randomString(32),
          ipAddress: ctx.request.ip,
        },
        { transaction }
      );
    }

    const confirmUrl = ShareSubscriptionHelper.confirmUrl(subscription);
    const usePublicBranding =
      share.team?.getPreference(TeamPreference.PublicBranding) ?? false;
    await new ShareSubscriptionConfirmEmail({
      to: email,
      documentTitle: document?.displayTitle ?? "",
      confirmUrl,
      teamName: usePublicBranding ? share.team?.name : undefined,
    }).schedule();

    ctx.body = { success: true };
  }
);

router.get(
  "shares.confirmSubscription",
  rateLimiter(RateLimiterStrategy.TenPerMinute),
  validate(T.SharesConfirmSubscriptionSchema),
  transaction(),
  async (ctx: Context<T.SharesConfirmSubscriptionReq>) => {
    const { id, token, follow } = ctx.input.query;
    const { transaction } = ctx;

    // Anti-prefetch: prevent email clients from pre-fetching the link
    if (!follow) {
      return ctx.redirectOnClient(ctx.request.href + "&follow=true");
    }

    const subscription = await ShareSubscription.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!subscription || subscription.isUnsubscribed) {
      ctx.redirect(`${env.URL}?notice=invalid-auth`);
      return;
    }

    const share = await Share.findByPk(subscription.shareId);

    if (!share?.allowSubscriptions) {
      ctx.redirect(`${env.URL}?notice=invalid-auth`);
      return;
    }

    const expectedToken = ShareSubscription.generateConfirmToken(subscription);

    if (!safeEqual(token, expectedToken)) {
      ctx.redirect(`${env.URL}?notice=invalid-auth`);
      return;
    }

    if (subscription.isTokenExpired && !subscription.isConfirmed) {
      ctx.redirect(`${env.URL}?notice=expired-token`);
      return;
    }

    subscription.confirmedAt = new Date();
    await subscription.save({ transaction });

    let redirectUrl = share?.canonicalUrl ?? env.URL;

    if (
      subscription.documentId &&
      subscription.documentId !== share.documentId
    ) {
      const doc = await Document.unsafeFindByPk(subscription.documentId);
      if (doc?.path) {
        redirectUrl = `${redirectUrl.replace(/\/$/, "")}${doc.path}`;
      }
    }

    ctx.redirect(`${redirectUrl}?notice=${QueryNotices.Subscribed}`);
  }
);

/**
 * Marks the share subscription in the request as unsubscribed, if the token is
 * valid.
 *
 * @param ctx The request context.
 * @returns The updated subscription, or undefined if the token is not valid.
 */
/**
 * Checks that the request credential is scoped to read the content a share exposes.
 *
 * @param ctx the request context.
 * @param isCollection whether the share is for a collection.
 * @throws AuthorizationError if the credential cannot read the shared content.
 */
const authorizeShareScope = (ctx: Context, isCollection: boolean) => {
  const readPaths = isCollection
    ? ["/api/collections.info", "/api/documents.info"]
    : ["/api/documents.info"];
  if (
    !readPaths.every((path) =>
      AuthenticationHelper.canAccess(path, ctx.auth.scope ?? ["*"])
    )
  ) {
    throw AuthorizationError("API key does not have access to this resource");
  }
};

const unsubscribeShare = async (ctx: Context<T.SharesUnsubscribeReq>) => {
  const { id, token } = ctx.input.query;
  const { transaction } = ctx;

  const subscription = await ShareSubscription.findByPk(id, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!subscription) {
    return;
  }

  const expectedToken =
    ShareSubscription.generateUnsubscribeToken(subscription);

  if (!safeEqual(token, expectedToken)) {
    return;
  }

  subscription.unsubscribedAt = new Date();
  await subscription.save({ transaction });
  return subscription;
};

router.get(
  "shares.unsubscribe",
  validate(T.SharesUnsubscribeSchema),
  transaction(),
  async (ctx: Context<T.SharesUnsubscribeReq>) => {
    const { follow } = ctx.input.query;

    // Anti-prefetch: prevent email clients from pre-fetching the link
    if (!follow) {
      return ctx.redirectOnClient(ctx.request.href + "&follow=true");
    }

    const subscription = await unsubscribeShare(ctx);
    if (!subscription) {
      ctx.redirect(`${env.URL}?notice=invalid-auth`);
      return;
    }

    const share = await Share.findByPk(subscription.shareId);
    const shareUrl = share?.canonicalUrl ?? env.URL;
    ctx.redirect(`${shareUrl}?notice=${QueryNotices.Unsubscribed}`);
  }
);

// Supports RFC 8058 one-click unsubscribe from the List-Unsubscribe header.
router.post(
  "shares.unsubscribe",
  validate(T.SharesUnsubscribeSchema),
  transaction(),
  async (ctx: Context<T.SharesUnsubscribeReq>) => {
    const subscription = await unsubscribeShare(ctx);
    if (!subscription) {
      throw AuthenticationError("Invalid unsubscribe token");
    }

    ctx.body = {
      success: true,
    };
  }
);

export default router;
