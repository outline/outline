import { setImmediate } from "node:timers/promises";
import { chunk } from "es-toolkit/compat";
import { Op } from "sequelize";
import { Hour } from "@shared/utils/time";
import { ProsemirrorHelper } from "@shared/utils/ProsemirrorHelper";
import { traceFunction } from "@server/logging/tracing";
import { Comment, type Document } from "@server/models";
import FileOperation from "@server/models/FileOperation";
import User from "@server/models/User";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import type { Context } from "@server/types";
import presentUser from "./user";

/** Number of documents presented concurrently before yielding to the event loop. */
const PRESENT_BATCH_SIZE = 10;

type Options = {
  /** Whether to render the document's public fields. */
  isPublic?: boolean;
  /** The root share ID when presenting a shared document. */
  shareId?: string;
  /** Always include the text of the document in the payload. */
  includeText?: boolean;
  /** Always include the data of the document in the payload. */
  includeData?: boolean;
  /** Include the updatedAt timestamp for public documents. */
  includeUpdatedAt?: boolean;
  /** Include the unresolved comment count. Each call triggers a Redis lookup
   * so only enable when the consumer needs the signal (e.g. MCP). */
  includeCommentCount?: boolean;
  /** Array of backlink document IDs to include in the response. */
  backlinkIds?: string[];
  /** Whether public inline comment anchors may be included. */
  allowPublicComments?: boolean;
};

async function presentDocument(
  ctx: Context | undefined,
  document: Document,
  options: Options | null | undefined = {}
) {
  options = {
    isPublic: false,
    ...options,
  };

  const asData = !ctx || Number(ctx?.headers["x-api-version"] ?? 0) >= 3;

  let data = await DocumentHelper.toJSON(
    document,
    options.isPublic
      ? {
          signedUrls: Hour.seconds,
          teamId: document.teamId,
          removeMarks: options.allowPublicComments ? undefined : ["comment"],
          internalUrlBase: `/s/${options.shareId}`,
        }
      : undefined
  );

  if (options.shareId && options.allowPublicComments) {
    const publicComments = await Comment.unscoped().findAll({
      attributes: ["id"],
      where: { documentId: document.id, isPublic: true },
    });
    const publicIds = new Set(publicComments.map((comment) => comment.id));
    data = ProsemirrorHelper.removeMarks(
      data,
      (mark) =>
        mark.type === "comment" && !publicIds.has(String(mark.attrs?.id ?? ""))
    );
  }

  const text =
    !asData || options?.includeText
      ? await DocumentHelper.toMarkdown(data, { includeTitle: false })
      : undefined;

  const res: Record<string, unknown> = {
    id: document.id,
    url: document.path,
    path: document.path,
    urlId: document.urlId,
    title: document.title,
    data:
      options?.includeData === false
        ? undefined
        : asData || options?.includeData
          ? data
          : undefined,
    text,
    icon: document.icon,
    color: document.color,
    tasks: {
      completed: 0,
      total: 0,
    },
    language: document.language,
    createdAt: document.createdAt,
    createdBy: undefined,
    updatedAt: document.updatedAt,
    updatedBy: undefined,
    publishedAt: document.publishedAt,
    archivedAt: document.archivedAt,
    deprecatedReason: document.deprecatedReason,
    deletedAt: document.deletedAt,
    deletedBy: undefined,
    collaboratorIds: [],
    ownerIds: [],
    revision: document.revisionCount,
    stateGeneration: document.stateGeneration,
    fullWidth: document.fullWidth,
    preferences: document.preferences,
    collectionId: undefined,
    parentDocumentId: undefined,
    lastViewedAt: undefined,
    isCollectionDeleted: undefined,
    backlinkIds: options?.backlinkIds,
  };

  if (!!document.views && document.views.length > 0) {
    res.lastViewedAt = document.views[0].updatedAt;
  }

  if (options.isPublic && !options.includeUpdatedAt) {
    delete res.updatedAt;
  }

  if (document.summary) {
    res.summary = document.summary;
  }

  if (!options.isPublic) {
    res.tasks = document.tasks;
    res.isCollectionDeleted = await document.isCollectionDeleted();
    res.collectionId = document.collectionId;
    // The owner of the personal collection that the document is in. Left out
    // when the collection is not loaded, so that the value is not cleared.
    if (!document.collectionId) {
      res.ownerId = null;
    } else if (document.collection !== undefined) {
      res.ownerId = document.collection?.ownerId ?? null;
    }
    res.parentDocumentId = document.parentDocumentId;
    res.createdBy = presentUser(document.createdBy);
    res.updatedBy = presentUser(document.updatedBy);
    res.collaboratorIds = document.collaboratorIds ?? [];
    res.ownerIds = document.ownerIds ?? [];
    res.templateId = document.templateId;
    res.insightsEnabled = document.insightsEnabled;
    res.popularityScore = document.popularityScore;
    if (document.deletedById) {
      const deletedBy =
        document.deletedBy ??
        (await document.$get("deletedBy", { paranoid: false }));
      if (deletedBy) {
        res.deletedBy = presentUser(deletedBy);
      }
    }
    if (options.includeCommentCount) {
      res.commentCount = await document.commentCount;
    }
    if (document.sourceMetadata) {
      const source = document.import ?? (await document.$get("import"));
      res.sourceMetadata = {
        importedAt: source?.createdAt ?? document.createdAt,
        importType: source?.format,
        createdByName: document.sourceMetadata.createdByName,
        fileName: document.sourceMetadata?.fileName,
        originalDocumentId: document.sourceMetadata?.originalDocumentId,
      };
    }
  }

  return res;
}

export default traceFunction({
  spanName: "presenters",
})(presentDocument);

/**
 * Batch-present multiple documents, fetching all related FileOperation and
 * deleting User records in a single query instead of one per document.
 *
 * @param ctx the context.
 * @param documents the documents to present.
 * @param options presentation options forwarded to presentDocument.
 * @returns array of presented document objects.
 */
export async function presentDocuments(
  ctx: Context | undefined,
  documents: Document[],
  options?: Options | null
) {
  const opts = { isPublic: false, ...options };

  if (!opts.isPublic) {
    const importIds = documents
      .filter((doc) => doc.sourceMetadata && doc.importId)
      .map((doc) => doc.importId!);

    if (importIds.length > 0) {
      const sources = await FileOperation.unscoped().findAll({
        where: { id: { [Op.in]: importIds } },
      });
      const sourceMap = new Map(sources.map((s) => [s.id, s]));

      for (const doc of documents) {
        if (doc.importId) {
          doc.import = sourceMap.get(doc.importId) ?? null;
        }
      }
    }

    // Deduplicated because a page of trashed documents is often the work of a
    // single person, and only for documents that arrived without the
    // association so that an eager loaded one is not overwritten.
    const deletedByIds = new Set(
      documents
        .filter((doc) => doc.deletedById && !doc.deletedBy)
        .map((doc) => doc.deletedById!)
    );

    if (deletedByIds.size > 0) {
      const users = await User.unscoped().findAll({
        where: { id: { [Op.in]: Array.from(deletedByIds) } },
        paranoid: false,
      });
      const userMap = new Map(users.map((user) => [user.id, user]));

      for (const doc of documents) {
        if (doc.deletedById && !doc.deletedBy) {
          doc.deletedBy = userMap.get(doc.deletedById) ?? null;
        }
      }
    }
  }

  // Yield between batches so that serializing a large page does not block the event loop.
  const results = [];
  for (const batch of chunk(documents, PRESENT_BATCH_SIZE)) {
    results.push(
      ...(await Promise.all(
        batch.map((document) => presentDocument(ctx, document, opts))
      ))
    );
    await setImmediate();
  }
  return results;
}
