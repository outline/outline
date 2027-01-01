import { traceFunction } from "@server/logging/tracing";
import {
  InvalidRequestError,
  ParamRequiredError,
  ValidationError,
} from "@server/errors";
import { Transaction } from "sequelize";
import { Collection, Document, Revision } from "@server/models";
import { authorize } from "@server/policies";
import type { Context } from "@server/types";

type Props = {
  /** The document to restore. Must be loaded with `paranoid: false`. */
  document: Document;
  /** Destination collection to restore into. Defaults to the original collection. */
  collectionId?: string | null;
  /** Destination parent document, null for the collection root. Defaults to the original parent. */
  parentDocumentId?: string | null;
  /** Revision to restore the document's content from, when not archived or deleted. The collection is not changed. */
  revisionId?: string | null;
};

/**
 * Restores a previously archived or deleted document, or restores an active
 * document's content to a specific revision. Archived and deleted documents
 * are re-attached to the destination collection's structure. Authorizes the
 * acting user against the document before any other check.
 *
 * @param ctx - the context, providing the acting user and transaction.
 * @param props - the document and restore options.
 * @returns the restored document.
 * @throws AuthorizationError if the user cannot restore the document.
 * @throws ValidationError if the destination collection is not active.
 * @throws InvalidRequestError if the destination parent document is invalid.
 * @throws NotFoundError if the given revision or parent does not exist.
 */
async function documentRestorer(
  ctx: Context,
  { document, collectionId, parentDocumentId, revisionId }: Props
): Promise<Document> {
  const { user } = ctx.auth;
  const { transaction } = ctx;

  if (!document.deletedAt && !document.archivedAt) {
    // restore an active document to a specific revision
    authorize(user, "update", document);
    if (!revisionId) {
      throw ParamRequiredError("revisionId is required");
    }

    const revision = await Revision.findByPk(revisionId, {
      transaction,
      rejectOnEmpty: true,
    });
    authorize(document, "restore", revision);

    // read the state under a row lock, so the collaboration server cannot
    // create it from the pre-restore content before this commits
    const { state } = await Document.unscoped().findOne({
      attributes: ["id", "state"],
      where: { id: document.id },
      transaction,
      lock: Transaction.LOCK.NO_KEY_UPDATE,
      paranoid: false,
      rejectOnEmpty: true,
    });
    document.state = state;

    await document.restoreFromRevision(revision);
    await document.saveWithCtx(ctx, undefined, { name: "restore" });
    return document;
  }

  authorize(user, document.deletedAt ? "restore" : "unarchive", document);

  const parent = parentDocumentId
    ? await Document.findByPkWithCtx(ctx, parentDocumentId, {
        rejectOnEmpty: true,
      })
    : undefined;

  if (parent) {
    if (parent.id === document.id) {
      throw InvalidRequestError("Cannot restore document inside itself");
    }

    const childDocumentIds = await document.findAllChildDocumentIds(undefined, {
      paranoid: false,
      transaction,
    });
    if (childDocumentIds.includes(parent.id)) {
      throw InvalidRequestError(
        "Cannot restore document inside one of its own children"
      );
    }

    authorize(user, "update", parent);

    if (!parent.publishedAt) {
      throw InvalidRequestError("Cannot restore document inside a draft");
    }
    if (collectionId && parent.collectionId !== collectionId) {
      throw InvalidRequestError(
        "Parent document must belong to the destination collection"
      );
    }
  }

  const sourceCollectionId = document.collectionId;
  const destCollectionId =
    collectionId ?? parent?.collectionId ?? sourceCollectionId;

  const srcCollection = sourceCollectionId
    ? await Collection.findByPkWithCtx(ctx, sourceCollectionId, {
        includeDocumentStructure: true,
        paranoid: false,
      })
    : undefined;

  const destCollection = destCollectionId
    ? await Collection.findByPkWithCtx(ctx, destCollectionId, {
        includeDocumentStructure: true,
      })
    : undefined;

  if (!destCollection?.isActive) {
    throw ValidationError(
      "Unable to restore, the collection may have been deleted or archived"
    );
  }
  authorize(user, "updateDocument", destCollection);

  if (sourceCollectionId && sourceCollectionId !== destCollection.id) {
    authorize(user, "updateDocument", srcCollection);
    await srcCollection?.removeDocumentInStructure(document, {
      save: true,
      transaction,
    });
  }

  // restore a previously archived or deleted document
  await document.restoreTo(ctx, {
    collectionId: destCollection.id,
    parentDocumentId,
  });

  return document;
}

export default traceFunction({
  spanName: "documentRestorer",
})(documentRestorer);
