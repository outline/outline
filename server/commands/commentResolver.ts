import { Document } from "@server/models";
import type { Comment } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import { authorize, can } from "@server/policies";
import { toHookContext } from "@server/context";
import { type Context, AuthenticationType } from "@server/types";

/**
 * Resolves or unresolves a comment thread, and writes the resolved state into
 * the comment marks of the document when the client cannot. Document editors
 * can change any thread, and the thread author can change their own thread
 * with comment access only.
 *
 * @param ctx the request context, which must have a transaction.
 * @param comment the top-level comment of the thread.
 * @param resolved the new resolved state.
 * @returns the updated comment.
 * @throws AuthorizationError if the user cannot change the thread.
 */
export default async function commentResolver(
  ctx: Context,
  comment: Comment,
  resolved: boolean
): Promise<Comment> {
  const { user } = ctx.auth;
  const { transaction } = ctx;

  authorize(user, resolved ? "resolve" : "unresolve", comment);

  await Document.unscoped().findOne({
    where: { id: comment.documentId },
    attributes: ["id"],
    transaction,
    lock: transaction.LOCK.NO_KEY_UPDATE,
  });
  const document = await Document.findByPkWithCtx(ctx, comment.documentId, {
    includeState: true,
    includeContent: true,
  });
  const isAuthor =
    comment.createdById === user.id && can(user, "comment", document);
  authorize(user, isAuthor ? "comment" : "update", document);

  // The web client of an editor writes the mark through collaboration. A
  // second write from the stored state, which can be stale, duplicates it.
  const clientWritesMark =
    ctx.auth.type === AuthenticationType.APP && can(user, "update", document);
  const updated = clientWritesMark
    ? null
    : ProsemirrorHelper.updateCommentMarks({
        docState: DocumentHelper.toState(document),
        commentId: comment.id,
        attrs: { resolved },
      });

  // Silent so that resolving a thread does not mark the document as updated.
  if (updated) {
    await document.update(
      { state: updated.state, content: updated.content },
      { ...toHookContext(ctx), transaction, silent: true }
    );
  }

  if (resolved) {
    comment.resolve(user);
  } else {
    comment.unresolve();
  }
  return comment.saveWithCtx(ctx, { silent: true });
}
