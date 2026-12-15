import Router from "@koa/router";
import { difference } from "es-toolkit/compat";
import { v4 as uuidv4 } from "uuid";
import { MentionType, IconType } from "@shared/types";
import { determineIconType } from "@shared/utils/icon";
import { commentParser } from "@server/editor";
import auth from "@server/middlewares/authentication";
import { commentingEnabled } from "@server/middlewares/feature";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { ValidationError } from "@server/errors";
import { Document, Comment, Collection, Reaction, Emoji } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import { TextHelper } from "@server/models/helpers/TextHelper";
import { authorize } from "@server/policies";
import { presentComment, presentPolicies } from "@server/presenters";
import { sequelize } from "@server/storage/database";
import type { Context } from "@server/types";
import { toHookContext } from "@server/context";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import pagination from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "comments.create",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  commentingEnabled(),
  validate(T.CommentsCreateSchema),
  async (ctx: Context<T.CommentsCreateReq>) => {
    const {
      id,
      documentId,
      parentCommentId,
      anchorText,
      anchorPrefix,
      anchorSuffix,
      anchorNodeId,
    } = ctx.input.body;
    const { user } = ctx.auth;
    const anchored = !!(anchorText || anchorNodeId);

    let document = await Document.findByPkWithCtx(ctx, documentId, {
      includeContent: false,
    });
    authorize(user, "comment", document);

    // Fetch remote images before the transaction opens, as this can be slow.
    const text = ctx.input.body.text
      ? await TextHelper.replaceImagesWithAttachments(
          ctx,
          ctx.input.body.text,
          user
        )
      : undefined;
    const data = text
      ? commentParser.parse(text).toJSON()
      : ctx.input.body.data;

    const commentId = id || uuidv4();

    await sequelize.transaction(async (transaction) => {
      ctx.transaction = transaction;

      if (anchored) {
        // Acquire the row lock on the document directly when anchoring so a
        // concurrent inline comment can't overwrite our state update.
        await Document.unscoped().findOne({
          where: { id: documentId },
          attributes: ["id"],
          transaction,
          lock: transaction.LOCK.NO_KEY_UPDATE,
        });

        document = await Document.findByPkWithCtx(ctx, documentId, {
          includeState: true,
          includeContent: true,
        });
        authorize(user, "comment", document);

        const docState = DocumentHelper.toState(document);

        const updated = anchorText
          ? ProsemirrorHelper.applyCommentMarkByText({
              docState,
              anchorText,
              commentId,
              userId: user.id,
              prefix: anchorPrefix,
              suffix: anchorSuffix,
            })
          : anchorNodeId
            ? ProsemirrorHelper.applyCommentMarkByNode({
                docState,
                anchorNodeId,
                commentId,
                userId: user.id,
              })
            : null;

        if (!updated) {
          throw ValidationError(
            "Could not anchor comment to the provided location in the document"
          );
        }

        // Save with hooks enabled so the AfterUpdate hook notifies the
        // collaboration server, but silently so the document is not marked
        // as updated by adding a comment.
        await document.update(
          { state: updated.state, content: updated.content },
          { ...toHookContext(ctx), transaction, silent: true }
        );
      }

      const comment = await Comment.createWithCtx(ctx, {
        id: commentId,
        data,
        createdById: user.id,
        documentId,
        parentCommentId,
      });

      comment.createdBy = user;

      ctx.body = {
        data: presentComment(comment),
        policies: presentPolicies(user, [comment]),
      };
    });
  }
);

router.post(
  "comments.info",
  auth(),
  commentingEnabled(),
  validate(T.CommentsInfoSchema),
  async (ctx: Context<T.CommentsInfoReq>) => {
    const { id, includeAnchorText } = ctx.input.body;
    const { user } = ctx.auth;

    const comment = await Comment.findByPk(id, {
      rejectOnEmpty: true,
    });
    const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
      // The body is only needed to resolve the anchor text.
      includeContent: !!includeAnchorText,
    });
    authorize(user, "read", comment);
    authorize(user, "read", document);

    comment.document = document;

    ctx.body = {
      data: presentComment(comment, { includeAnchorText }),
      policies: presentPolicies(user, [comment]),
    };
  }
);

router.post(
  "comments.list",
  auth(),
  pagination(),
  commentingEnabled(),
  validate(T.CommentsListSchema),
  async (ctx: Context<T.CommentsListReq>) => {
    const {
      sort,
      direction,
      documentId,
      parentCommentId,
      statusFilter,
      collectionId,
      includeAnchorText,
    } = ctx.input.body;
    const { user } = ctx.auth;
    authorize(user, "listComments", user.team);

    let document: Document | null = null;
    let collection: Collection | null = null;
    if (documentId) {
      document = await Document.findByPkWithCtx(ctx, documentId, {
        // The body is only needed to resolve anchor text for each comment.
        includeContent: !!includeAnchorText,
      });
      authorize(user, "read", document);
    } else if (collectionId) {
      collection = await Collection.findByPkWithCtx(ctx, collectionId);
      authorize(user, "readDocument", collection);
    }

    const { comments, total } = await Comment.findAllWithCtx(ctx, {
      document,
      collectionId: collection?.id,
      parentCommentId,
      statusFilter,
      includeDocuments: includeAnchorText,
      sort,
      direction,
      offset: ctx.state.pagination.offset,
      limit: ctx.state.pagination.limit,
    });

    ctx.body = {
      pagination: { ...ctx.state.pagination, total },
      data: comments.map((comment) =>
        presentComment(comment, { includeAnchorText })
      ),
      policies: presentPolicies(user, comments),
    };
  }
);

router.post(
  "comments.update",
  auth(),
  commentingEnabled(),
  validate(T.CommentsUpdateSchema),
  async (ctx: Context<T.CommentsUpdateReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    let text: string | undefined;

    // Fetch remote images before the transaction opens, as this can be slow.
    if (ctx.input.body.text) {
      const comment = await Comment.findByPk(id, { rejectOnEmpty: true });
      const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
        includeContent: false,
      });
      authorize(user, "update", comment);
      authorize(user, "comment", document);

      text = await TextHelper.replaceImagesWithAttachments(
        ctx,
        ctx.input.body.text,
        user
      );
    }

    const data = text
      ? commentParser.parse(text).toJSON()
      : ctx.input.body.data;

    await sequelize.transaction(async (transaction) => {
      ctx.transaction = transaction;

      const comment = await Comment.findByPk(id, {
        transaction,
        rejectOnEmpty: true,
        lock: {
          level: transaction.LOCK.NO_KEY_UPDATE,
          of: Comment,
        },
      });
      const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
        includeContent: false,
      });
      authorize(user, "update", comment);
      authorize(user, "comment", document);

      let newMentionIds: string[] = [];

      if (data !== undefined) {
        const existingMentionIds = ProsemirrorHelper.parseMentions(
          ProsemirrorHelper.toProsemirror(comment.data),
          { type: MentionType.User }
        ).map((mention) => mention.id);
        const updatedMentionIds = ProsemirrorHelper.parseMentions(
          ProsemirrorHelper.toProsemirror(data),
          { type: MentionType.User }
        ).map((mention) => mention.id);

        const existingGroupMentionIds = ProsemirrorHelper.parseMentions(
          ProsemirrorHelper.toProsemirror(comment.data),
          { type: MentionType.Group }
        ).map((mention) => mention.id);
        const updatedGroupMentionIds = ProsemirrorHelper.parseMentions(
          ProsemirrorHelper.toProsemirror(data),
          { type: MentionType.Group }
        ).map((mention) => mention.id);

        newMentionIds = [
          ...difference(updatedMentionIds, existingMentionIds),
          ...difference(updatedGroupMentionIds, existingGroupMentionIds),
        ];

        comment.data = data;
      }

      await comment.saveWithCtx(ctx, undefined, { data: { newMentionIds } });

      ctx.body = {
        data: presentComment(comment),
        policies: presentPolicies(user, [comment]),
      };
    });
  }
);

router.post(
  "comments.delete",
  auth(),
  commentingEnabled(),
  validate(T.CommentsDeleteSchema),
  transaction(),
  async (ctx: Context<T.CommentsDeleteReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const comment = await Comment.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
      lock: {
        level: transaction.LOCK.NO_KEY_UPDATE,
        of: Comment,
      },
    });
    const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
      includeContent: false,
    });
    authorize(user, "delete", comment);
    authorize(user, "comment", document);

    await comment.destroyWithCtx(ctx);

    ctx.body = {
      success: true,
    };
  }
);

router.post(
  "comments.resolve",
  auth(),
  commentingEnabled(),
  validate(T.CommentsResolveSchema),
  transaction(),
  async (ctx: Context<T.CommentsResolveReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const comment = await Comment.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
      lock: {
        level: transaction.LOCK.NO_KEY_UPDATE,
        of: Comment,
      },
    });
    const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
      includeContent: false,
    });
    authorize(user, "resolve", comment);
    authorize(user, "update", document);

    comment.resolve(user);
    await comment.saveWithCtx(ctx, { silent: true });

    ctx.body = {
      data: presentComment(comment),
      policies: presentPolicies(user, [comment]),
    };
  }
);

router.post(
  "comments.unresolve",
  auth(),
  commentingEnabled(),
  validate(T.CommentsUnresolveSchema),
  transaction(),
  async (ctx: Context<T.CommentsUnresolveReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const comment = await Comment.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
      lock: {
        level: transaction.LOCK.NO_KEY_UPDATE,
        of: Comment,
      },
    });
    const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
      includeContent: false,
    });
    authorize(user, "unresolve", comment);
    authorize(user, "update", document);

    comment.unresolve();
    await comment.saveWithCtx(ctx, { silent: true });

    ctx.body = {
      data: presentComment(comment),
      policies: presentPolicies(user, [comment]),
    };
  }
);

router.post(
  "comments.add_reaction",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  commentingEnabled(),
  validate(T.CommentsReactionSchema),
  transaction(),
  async (ctx: Context<T.CommentsReactionReq>) => {
    const { id, emoji } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const comment = await Comment.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
      lock: {
        level: transaction.LOCK.NO_KEY_UPDATE,
        of: Comment,
      },
    });
    const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
      includeContent: false,
    });

    authorize(user, "comment", document);
    authorize(user, "addReaction", comment);

    if (determineIconType(emoji) === IconType.Custom) {
      const customEmoji = await Emoji.findByPk(emoji, {
        transaction,
      });
      authorize(user, "read", customEmoji);
    }

    await Reaction.findOrCreateWithCtx(
      ctx,
      {
        where: {
          emoji,
          userId: user.id,
          commentId: id,
        },
      },
      {
        persist: false,
      }
    );

    ctx.body = {
      success: true,
    };
  }
);

router.post(
  "comments.remove_reaction",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  commentingEnabled(),
  validate(T.CommentsReactionSchema),
  transaction(),
  async (ctx: Context<T.CommentsReactionReq>) => {
    const { id, emoji } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const comment = await Comment.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
      lock: {
        level: transaction.LOCK.NO_KEY_UPDATE,
        of: Comment,
      },
    });
    const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
      includeContent: false,
    });

    authorize(user, "comment", document);
    authorize(user, "removeReaction", comment);

    const reaction = await Reaction.findOne({
      where: { emoji, userId: user.id, commentId: id },
      transaction,
    });
    authorize(user, "delete", reaction);

    await reaction.destroy(toHookContext(ctx));

    ctx.body = {
      success: true,
    };
  }
);

export default router;
