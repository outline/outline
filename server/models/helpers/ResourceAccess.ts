import type { WhereOptions } from "sequelize";
import { Op, Sequelize } from "sequelize";
import isUUID from "validator/lib/isUUID";
import { ValidationError } from "@server/errors";

/** The attributes needed to decide whether a document is part of a grant. */
interface DocumentLocation {
  id: string;
  parentDocumentId?: string | null;
  collectionId?: string | null;
}

/**
 * The documents and collections that a restricted credential can reach. This
 * only ever narrows what the user can access, the policies still apply.
 */
export class ResourceAccess {
  /**
   * Whether a restricted credential may call the API method. Methods that are
   * not listed are rejected, so that new endpoints are closed until reviewed.
   *
   * @param path the request path.
   * @returns true if the method enforces resource access.
   */
  public static canAccessPath(path: string) {
    const resource = path.split("?")[0].split("#")[0].split("/").pop() ?? "";
    const [namespace] = resource.split(".");

    return (
      ResourceAccess.namespaces.has(namespace) ||
      ResourceAccess.methods.has(resource)
    );
  }

  private readonly collectionIds: Set<string>;

  private readonly documentIds: Set<string>;

  /**
   * @param collectionIds the ids of the granted collections.
   * @param documentIds the ids of the granted documents and their descendants.
   */
  constructor(collectionIds: string[], documentIds: string[]) {
    this.collectionIds = new Set(collectionIds);
    this.documentIds = new Set(documentIds);
  }

  /**
   * Whether the collection was granted as a whole.
   *
   * @param id the id of the collection.
   * @returns true if the collection is granted.
   */
  public includesCollection(id: string | null | undefined) {
    return !!id && this.collectionIds.has(id);
  }

  /**
   * Whether the document is granted directly, through an ancestor, or through
   * its collection.
   *
   * @param document the document to check.
   * @returns true if the document is granted.
   */
  public includesDocument(document: DocumentLocation) {
    return (
      this.documentIds.has(document.id) ||
      this.includesCollection(document.collectionId) ||
      // Covers documents created under a granted document in this request.
      (!!document.parentDocumentId &&
        this.documentIds.has(document.parentDocumentId))
    );
  }

  /**
   * Whether an item that belongs to a document or collection is granted.
   *
   * @param item the item, with its document loaded when it has one.
   * @returns true if the document or collection of the item is granted.
   */
  public includesItem(item: {
    documentId?: string | null;
    collectionId?: string | null;
    document?: DocumentLocation | null;
  }) {
    if (item.documentId) {
      return (
        this.documentIds.has(item.documentId) ||
        (!!item.document && this.includesDocument(item.document))
      );
    }
    return this.includesCollection(item.collectionId);
  }

  /**
   * Returns the condition that limits a query on a model with `id` and
   * `collectionId` columns to the granted documents.
   *
   * @returns the where condition.
   */
  public documentWhere(): WhereOptions {
    return {
      [Op.or]: [
        { collectionId: Array.from(this.collectionIds) },
        { id: Array.from(this.documentIds) },
      ],
    };
  }

  /**
   * Returns the condition that limits a notification query to notifications
   * about granted content, or about no document or collection at all.
   *
   * @returns the where condition.
   * @throws ValidationError if a granted id is not a UUID.
   */
  public notificationWhere(): WhereOptions {
    const collectionIds = Array.from(this.collectionIds);

    // The ids are put in the SQL as a literal cannot use query replacements.
    if (!collectionIds.every((id) => isUUID(id))) {
      throw ValidationError("Invalid collection id");
    }

    return {
      [Op.or]: [
        { documentId: { [Op.is]: null }, collectionId: { [Op.is]: null } },
        { documentId: Array.from(this.documentIds) },
        { documentId: { [Op.is]: null }, collectionId: collectionIds },
        ...(collectionIds.length
          ? [
              {
                documentId: {
                  [Op.in]: Sequelize.literal(
                    `(SELECT id FROM documents WHERE "collectionId" IN (${collectionIds
                      .map((id) => `'${id}'`)
                      .join(",")}))`
                  ),
                },
              },
            ]
          : []),
      ],
    };
  }

  /** Namespaces where every method authorizes the document or collection. */
  private static namespaces = new Set([
    "attachments",
    "collections",
    "comments",
    "documents",
    "files",
    "groupMemberships",
    "notifications",
    "pins",
    "reactions",
    "relationships",
    "revisions",
    "shares",
    "stars",
    "subscriptions",
    "templates",
    "userMemberships",
    "views",
  ]);

  /** Other methods that only read workspace data, or filter by access. */
  private static methods = new Set([
    // Each batched request is authenticated again under its own method.
    "batch",
    "auth.info",
    "emojis.info",
    "emojis.list",
    "emojis.redirect",
    "events.list",
    "groups.info",
    "groups.list",
    "groups.memberships",
    "suggestions.mention",
    "urls.unfurl",
    "users.info",
    "users.list",
  ]);
}
