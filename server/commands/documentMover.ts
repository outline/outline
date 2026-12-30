import { Transaction } from "sequelize";
import { traceFunction } from "@server/logging/tracing";
import { Document, Collection, Pin } from "@server/models";
import type { Context } from "@server/types";

type Props = {
  /** Document which is being moved */
  document: Document;
  /** Destination collection to which the document is moved */
  collectionId: string | null;
  /** ID of parent under which the document is moved */
  parentDocumentId?: string | null;
  /** Position of moved document within document structure */
  index?: number;
};

type Result = {
  collections: Collection[];
  documents: Document[];
  collectionChanged: boolean;
};

async function documentMover(
  ctx: Context,
  {
    document,
    collectionId,
    parentDocumentId = null,
    // convert undefined to null so parentId comparison treats them as equal
    index,
  }: Props
): Promise<Result> {
  const { user } = ctx.auth;
  const { transaction } = ctx;
  await Document.lockForStructureChange(document, transaction);

  const collectionChanged = collectionId !== document.collectionId;
  const previousCollectionId = document.collectionId;
  const result: Result = {
    collections: [],
    documents: [],
    collectionChanged,
  };

  // Load the current and the next collection upfront and lock them
  const collection = await Collection.findByPkWithCtx(
    ctx,
    document.collectionId!,
    {
      includeMemberships: false,
      includeDocumentStructure: true,
      lock: Transaction.LOCK.NO_KEY_UPDATE,
      paranoid: false,
    }
  );

  let newCollection = collection;
  if (collectionChanged && collectionId) {
    newCollection = await Collection.findByPkWithCtx(ctx, collectionId, {
      includeMemberships: false,
      includeDocumentStructure: true,
      lock: Transaction.LOCK.NO_KEY_UPDATE,
    });
  } else if (!collectionId) {
    newCollection = null;
  }

  if (document.publishedAt) {
    // Remove the document from the current collection
    const response = await collection?.removeDocumentInStructure(document, {
      transaction,
      save: collectionChanged,
    });

    let documentJson = response?.[0];
    const fromIndex = response?.[1] || 0;

    if (!documentJson) {
      documentJson = await document.toNavigationNode({ transaction });
    }

    // if we're reordering from within the same parent
    // the original and destination collection are the same,
    // so when the initial item is removed above, the list will reduce by 1.
    // We need to compensate for this when reordering
    const toIndex =
      index !== undefined &&
      document.parentDocumentId === parentDocumentId &&
      document.collectionId === collectionId &&
      fromIndex < index
        ? index - 1
        : index;

    // Update the properties on the document record, this must be done after
    // the toIndex is calculated above
    document.collectionId = collectionId;
    document.parentDocumentId = parentDocumentId;
    document.lastModifiedById = user.id;
    document.updatedBy = user;

    if (newCollection) {
      // Add the document and it's tree to the new collection
      await newCollection.addDocumentToStructure(document, toIndex, {
        documentJson,
        transaction,
      });
    }
  } else {
    document.collectionId = collectionId;
    document.parentDocumentId = parentDocumentId;
    document.lastModifiedById = user.id;
    document.updatedBy = user;

    const siblings = newCollection?.getChildDocuments(parentDocumentId) ?? [];
    document.previousDocumentId =
      siblings.slice(0, index ?? 0).at(-1)?.id ?? null;

    // A personal collection has no drafts, so a draft moved into it is published.
    if (newCollection?.isPersonal) {
      // Without an index the document is appended, as for a published move.
      await document.publish(ctx, {
        collectionId,
        index: index ?? siblings.length,
      });
    }
  }

  if (collection && document.publishedAt) {
    result.collections.push(collection);
  }

  // If the collection has changed then we also need to update the properties
  // on all of the documents children to reflect the new collectionId
  if (collectionChanged) {
    // Efficiently find the ID's of all the documents that are children of
    // the moved document and update in one query
    const childDocumentIds = await document.findAllChildDocumentIds();

    if (collectionId) {
      // Reload the collection to get relationship data
      newCollection = await Collection.findByPkWithCtx(ctx, collectionId, {
        includeDocumentStructure: true,
        rejectOnEmpty: true,
      });

      result.collections.push(newCollection);

      await Document.update(
        {
          collectionId: newCollection.id,
        },
        {
          transaction,
          where: {
            id: childDocumentIds,
          },
        }
      );
    } else {
      // document will be moved to drafts
      document.publishedAt = null;

      // point children's parent to moved document's parent
      await Document.update(
        {
          parentDocumentId: document.parentDocumentId,
        },
        {
          transaction,
          where: {
            id: childDocumentIds,
          },
        }
      );
    }

    // We must reload from the database to get the relationship data
    const documents = await Document.unsafeFindAll({
      where: {
        id: childDocumentIds,
      },
      transaction,
    });

    document.collection = newCollection;
    result.documents.push(
      ...documents.map((doc) => {
        if (newCollection) {
          doc.collection = newCollection;
        }
        return doc;
      })
    );

    // Remove pins of the moved documents to the previous collection, to prevent
    // a document being pinned from another collection. Pins are not shown for
    // documents in a personal collection, so pins to home are removed there too.
    const pins = await Pin.findAll({
      where: {
        documentId: [document.id, ...childDocumentIds],
        ...(newCollection?.isPersonal
          ? {}
          : { collectionId: previousCollectionId }),
      },
      transaction,
      lock: Transaction.LOCK.UPDATE,
    });

    for (const pin of pins) {
      await pin.destroyWithCtx(ctx);
    }
  }

  result.documents.push(document);

  await document.saveWithCtx(ctx, undefined, {
    name: "move",
    data: {
      collectionIds: result.collections.map((c) => c.id),
      documentIds: result.documents.map((d) => d.id),
    },
  });

  // we need to send all updated models back to the client
  return result;
}

export default traceFunction({
  spanName: "documentMover",
})(documentMover);
