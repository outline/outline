import type { WhereOptions } from "sequelize";
import { Op } from "sequelize";
import isUUID from "validator/lib/isUUID";
import type { NavigationNode } from "@shared/types";
import { flattenTree } from "@shared/utils/tree";
import { UrlHelper } from "@shared/utils/UrlHelper";
import {
  AuthorizationError,
  InvalidRequestError,
  NotFoundError,
  PaymentRequiredError,
} from "@server/errors";
import type { User } from "@server/models";
import { Collection, Document, Share } from "@server/models";
import { authorize, can } from "@server/policies";

type LoadPublicShareProps = {
  id: string;
  collectionId?: string;
  documentId?: string;
  teamId?: string;
};

export async function loadPublicShare({
  id,
  collectionId,
  documentId,
  teamId,
}: LoadPublicShareProps) {
  const urlId =
    !isUUID(id) && UrlHelper.SHARE_URL_SLUG_REGEX.test(id) ? id : undefined;

  if (urlId && !teamId) {
    throw InvalidRequestError("teamId required for fetching share using urlId");
  }

  const where: WhereOptions<Share> = {
    revokedAt: {
      [Op.is]: null,
    },
    published: true,
  };

  if (urlId) {
    where.urlId = id;
    where.teamId = teamId;
  } else {
    where.id = id;
  }

  const share = await Share.findOne({
    where,
    include: [
      {
        model: Document.scope("withDrafts"),
        as: "document",
        include: [
          {
            model: Collection.scope("withDocumentStructure"),
            as: "collection",
            required: false,
          },
        ],
      },
      {
        model: Collection.scope("withDocumentStructure"),
        as: "collection",
      },
    ],
  });

  if (
    !share ||
    share.isExpired ||
    (teamId && share.teamId !== teamId) ||
    !!share.team.suspendedAt ||
    !!share.collection?.archivedAt ||
    !!share.document?.archivedAt
  ) {
    throw NotFoundError();
  }

  const isDraftWithoutCollection =
    !!share.document?.isDraft && !share.document.collectionId;
  const associatedCollection = share.collection ?? share.document?.collection;

  if (
    !share.team.sharing ||
    (!isDraftWithoutCollection && !associatedCollection?.sharing)
  ) {
    throw AuthorizationError();
  }

  let sharedTree: NavigationNode | null = null;
  let document: Document | null = null;

  if (share.collection) {
    sharedTree = share.collection.toNavigationNode(
      await share.collection.structureFor(null)
    );
  } else if (share.document && share.includeChildDocuments) {
    sharedTree = await loadDocumentShareTree(share, associatedCollection);
  }

  if (sharedTree && share.domain) {
    sharedTree.url = "";
  }

  if (collectionId && collectionId !== share.collectionId) {
    throw AuthorizationError();
  }

  if (documentId && documentId !== share.documentId) {
    document = await Document.findByPk(documentId, {
      rejectOnEmpty: true,
    });

    let isDocumentAccessible = share.documentId === document.id;

    if (share.includeChildDocuments) {
      const allIdsInSharedTree = getAllIdsInSharedTree(sharedTree);
      isDocumentAccessible = allIdsInSharedTree.includes(document.id);
    }

    if (!isDocumentAccessible) {
      throw AuthorizationError();
    }
  } else {
    document = share.document;
  }

  if (document?.isTrialImport) {
    throw PaymentRequiredError();
  }

  return {
    share,
    sharedTree,
    collection: share.collection,
    document,
  };
}

type LoadShareWithParentProps = {
  collectionId?: string;
  documentId?: string;
  user: User;
};

export async function loadShareWithParent({
  collectionId,
  documentId,
  user,
}: LoadShareWithParentProps) {
  const where: WhereOptions<Share> = {
    revokedAt: {
      [Op.is]: null,
    },
    teamId: user.teamId,
  };

  if (collectionId) {
    where.collectionId = collectionId;
  } else if (documentId) {
    where.documentId = documentId;
  }

  const share = await Share.scope({
    method: ["withCollectionPermissions", user.id],
  }).findOne({ where });

  if (collectionId || !documentId) {
    if (!share) {
      throw NotFoundError();
    }

    authorize(user, "read", share);

    if (collectionId) {
      authorize(user, "read", share.collection);
    }

    return { share, parentShare: null };
  }

  if (share) {
    authorize(user, "read", share);
    authorize(user, "read", share.document);
  }

  // A document without its own share can still inherit one from a parent.
  const document =
    share?.document ??
    (await Document.findByPk(documentId, { userId: user.id }));

  if (!document || !can(user, "read", document)) {
    throw NotFoundError();
  }

  const docCollectionId = document.collectionId;
  let parentShare: Share | null = null;

  // Load the parent shares and return one (needed for share toggle in UI).
  if (docCollectionId) {
    const [parentDocIds, collectionShare] = await Promise.all([
      // Drafts and archived documents are not in the shared tree, so they
      // cannot inherit a parent share.
      document.isDraft || document.archivedAt
        ? []
        : document.findAllParentDocumentIds(),
      Share.scope([
        { method: ["withCollectionPermissions", user.id] },
        "notExpired",
      ]).findOne({
        where: {
          revokedAt: {
            [Op.is]: null,
          },
          published: true,
          teamId: user.teamId,
          collectionId: docCollectionId,
        },
      }),
    ]);

    // prefer collection share if it exists and user has read access. A
    // collection share never includes restricted documents.
    if (
      collectionShare &&
      !document.isPrivate &&
      can(user, "read", collectionShare) &&
      can(user, "read", collectionShare.collection)
    ) {
      parentShare = collectionShare;
    } else if (parentDocIds.length) {
      const allParentShares = await Share.scope([
        { method: ["withCollectionPermissions", user.id] },
        "notExpired",
      ]).findAll({
        where: {
          revokedAt: {
            [Op.is]: null,
          },
          published: true,
          teamId: user.teamId,
          includeChildDocuments: true,
          documentId: parentDocIds,
        },
      });

      const readableShares = allParentShares.filter(
        (s) => can(user, "read", s) && can(user, "read", s.document)
      );
      parentShare = document.isPrivate
        ? await findShareIncludingDocument(document, readableShares)
        : (readableShares[0] ?? null);
    }
  }

  return { share, parentShare };
}

/**
 * Recursively extracts all document IDs from a shared tree navigation node.
 *
 * @param sharedTree The navigation node representing the shared tree.
 * @returns Array of all document IDs in the tree.
 */
export function getAllIdsInSharedTree(
  sharedTree: NavigationNode | null
): string[] {
  return flattenTree(sharedTree).map((node) => node.id);
}

/**
 * Loads the tree that a document share exposes, which is the subtree of the
 * shared document that the share's creator can read.
 *
 * @param share the document share, with its user loaded.
 * @param collection the collection of the shared document.
 * @returns the root node of the tree, or null.
 */
export async function loadDocumentShareTree(
  share: Share,
  collection: Collection | null | undefined
): Promise<NavigationNode | null> {
  if (!share.documentId || !collection) {
    return null;
  }

  const [node] = await collection.structureFor(share.user, {
    documentId: share.documentId,
  });
  return node ?? null;
}

/**
 * Find the first share whose public tree includes the document.
 *
 * @param document the document to look for.
 * @param shares the document shares to check, in order.
 * @returns the first share that includes the document, or null.
 */
async function findShareIncludingDocument(
  document: Document,
  shares: Share[]
): Promise<Share | null> {
  if (!shares.length || !document.collectionId) {
    return null;
  }

  const collection = await Collection.findByPk(document.collectionId, {
    includeDocumentStructure: true,
  });

  for (const share of shares) {
    const tree = await loadDocumentShareTree(share, collection);
    if (getAllIdsInSharedTree(tree).includes(document.id)) {
      return share;
    }
  }

  return null;
}
