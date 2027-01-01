import type { AuthInfo, CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { errToString } from "@shared/utils/error";
import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import env from "@server/env";
import { AuthorizationError } from "@server/errors";
import { Collection, Share, type Team, type User } from "@server/models";
import { addTags } from "@server/logging/tracer";
import { traceFunction } from "@server/logging/tracing";
import { can } from "@server/policies";
import { type Context, AuthenticationType } from "@server/types";
import type { NavigationNode } from "@shared/types";

interface McpContext {
  http?: { authInfo?: AuthInfo };
}

/**
 * Asserts that the granted OAuth scopes cover an API method, for tool
 * arguments that perform an action REST guards with a separate method.
 *
 * @param path - the API method, for example "documents.archive".
 * @param scopes - the OAuth scopes granted to the access token.
 * @throws {AuthorizationError} if the scopes do not cover the method.
 */
export function authorizeScope(path: string, scopes: string[]) {
  if (!AuthenticationHelper.canAccess(path, scopes)) {
    throw AuthorizationError(
      "Access token does not have access to this resource"
    );
  }
}

/**
 * Extracts the authenticated user from the MCP request handler extra object.
 *
 * @param context - the extra object passed to MCP tool handlers.
 * @returns the authenticated user.
 */
export function getActorFromContext(context: McpContext) {
  return context.http?.authInfo?.extra?.user as User;
}

/**
 * Constructs a minimal Context from the MCP request context for use with
 * server commands that require a Koa-style context.
 *
 * @param context - the MCP request context.
 * @returns a partial Context suitable for command functions.
 */
export function buildAPIContext(context: McpContext) {
  const user = context.http?.authInfo?.extra?.user as User;
  const token = context.http?.authInfo?.token ?? "";
  const ip = context.http?.authInfo?.extra?.ip as string | undefined;

  const auth = {
    user,
    token,
    type: AuthenticationType.MCP,
  };

  return {
    auth,
    ip,
    request: { secure: env.URL.startsWith("https://") },
    cookies: { get: () => undefined, set: () => undefined },
  } as unknown as Context;
}

/**
 * Builds a zod schema for an optional string MCP tool input that coerces
 * empty strings to `undefined`. MCP clients sometimes send `""` for fields
 * the caller intended to omit. Use this for identifier, query, and similar
 * fields where `""` is not a meaningful value — keep `z.string().optional()`
 * for content/text fields where an empty string is a valid input (e.g.
 * clearing a description).
 *
 * @returns a zod schema accepting `string | undefined`, with `""` treated as `undefined`.
 */
export function optionalString() {
  return z
    .string()
    .optional()
    .transform((v) => (v === "" ? undefined : v));
}

/** The URI of the MCP resource that lists the available named icons. */
export const iconNamesResourceUri = "outline://icons";

/**
 * Helper function to format successful MCP tool responses.
 *
 * Empty arrays return a single `[]` text block so MCP clients that reject
 * `content: []` can still distinguish zero results from a broken response.
 *
 * @param data - the data to include in the response.
 * @returns a formatted response object for MCP tools.
 */
export function success<T>(data: T | T[]): CallToolResult {
  const payload = Array.isArray(data) ? data : [data];

  if (payload.length === 0) {
    return {
      content: [{ type: "text" as const, text: JSON.stringify([]) }],
    };
  }

  return {
    content: payload.map((item) => ({
      type: "text" as const,
      text: JSON.stringify(item),
    })),
  };
}

/** Tells MCP clients how to read the next page of a list, for tool descriptions. */
export const paginationHint =
  "Results are returned in pages: when the last result includes nextOffset, call this tool again with offset set to that value to read the next page.";

/**
 * Helper function to format one page of a list for MCP tool responses. When
 * more results remain, nextOffset is added to the last item so that every
 * block is still a list item.
 *
 * @param items - the presented items on this page.
 * @param page - the requested offset and limit, and whether more results remain.
 * @returns a formatted response object for MCP tools.
 */
export function successPage(
  items: object[],
  {
    offset,
    limit,
    hasMore,
  }: { offset: number; limit: number; hasMore: boolean }
): CallToolResult {
  return success(
    items.map((item, index) =>
      hasMore && index === items.length - 1
        ? { ...item, nextOffset: offset + limit }
        : item
    )
  );
}

/**
 * Helper function to format error MCP tool responses.
 *
 * @param message - the error message or error to include in the response.
 * @returns a formatted error response object for MCP tools.
 */
export function error(err: unknown): CallToolResult {
  const message = errToString(err);

  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

/**
 * Wraps an MCP tool handler with Datadog tracing. Each invocation creates a
 * span under the `outline-mcp` service with the tool name as the resource,
 * and tags it with the acting user and team IDs.
 *
 * @param toolName - the name of the MCP tool being traced.
 * @param handler - the handler function to wrap.
 * @returns the wrapped handler with tracing enabled.
 */
/* oxlint-disable @typescript-eslint/no-explicit-any */
export function withTracing<F extends (...args: any[]) => any>(
  toolName: string,
  handler: F
): F {
  return traceFunction({
    serviceName: "mcp",
    spanName: "tool",
    resourceName: toolName,
  })(function tracedHandler(this: any, ...args: any[]) {
    const context = args[args.length - 1];
    const user = getActorFromContext(context);
    if (user) {
      addTags({
        "mcp.tool": toolName,
        "request.userId": user.id,
        "request.teamId": user.teamId,
      });
    }
    return handler.apply(this, args);
  } as F);
}
/* oxlint-enable @typescript-eslint/no-explicit-any */

/**
 * Builds a map from document ID to its zero-based index among siblings,
 * derived from a collection's document structure.
 *
 * @param nodes - the top-level navigation nodes from a collection's documentStructure.
 * @returns a map of document ID to sibling index.
 */
export function buildSiblingIndexMap(
  nodes: NavigationNode[]
): Map<string, number> {
  const map = new Map<string, number>();

  function walk(children: NavigationNode[]) {
    children.forEach((node, idx) => {
      map.set(node.id, idx);
      walk(node.children);
    });
  }

  walk(nodes);
  return map;
}

/**
 * Builds a human-readable breadcrumb string showing a document's location.
 * The path includes only ancestors (collection name plus any parent document
 * titles) — not the document itself, since callers already have the title.
 * Documents at the root of a collection get just the collection name.
 *
 * @param documentId - the ID of the document to locate.
 * @param structure - the collection's documentStructure tree, may be null.
 * @param collectionName - the name of the containing collection.
 * @returns the breadcrumb string, e.g. "Engineering › Onboarding".
 */
export function buildBreadcrumb(
  documentId: string,
  structure: NavigationNode[] | null | undefined,
  collectionName: string
): string {
  const ancestors: string[] = [];

  if (structure) {
    const findPath = (nodes: NavigationNode[], chain: string[]): boolean => {
      for (const node of nodes) {
        if (node.id === documentId) {
          ancestors.push(...chain);
          return true;
        }
        if (findPath(node.children, [...chain, node.title])) {
          return true;
        }
      }
      return false;
    };

    findPath(structure, []);
  }

  return [collectionName, ...ancestors].join(" › ");
}

/**
 * Builds breadcrumb strings for every document in a collection's structure in
 * a single traversal. Prefer this over repeated `buildBreadcrumb` calls when
 * more than one document from the same collection needs a breadcrumb.
 *
 * @param structure - the collection's documentStructure tree, may be null.
 * @param collectionName - the name of the containing collection.
 * @returns a map from document ID to breadcrumb string.
 */
function buildBreadcrumbMap(
  structure: NavigationNode[] | null | undefined,
  collectionName: string
): Map<string, string> {
  const breadcrumbs = new Map<string, string>();

  const walk = (nodes: NavigationNode[], chain: string[]) => {
    const breadcrumb = [collectionName, ...chain].join(" › ");
    for (const node of nodes) {
      breadcrumbs.set(node.id, breadcrumb);
      if (node.children.length) {
        walk(node.children, [...chain, node.title]);
      }
    }
  };

  if (structure) {
    walk(structure, []);
  }

  return breadcrumbs;
}

/**
 * Resolves a breadcrumb string for a document by loading its collection's
 * cached documentStructure. Returns undefined when the document has no
 * collection, the collection cannot be loaded, or the user lacks read
 * access to the collection — the latter prevents leaking collection and
 * ancestor names to users granted access to a single nested document via
 * direct membership without wider collection access.
 *
 * The document's `collection` association is used when it is already loaded
 * with the user's memberships, avoiding a second query for it.
 *
 * @param document - the document to build a breadcrumb for.
 * @param user - the user performing the action, used to authorize collection access.
 * @returns the breadcrumb string, or undefined.
 */
export async function getDocumentBreadcrumb(
  document: {
    id: string;
    collectionId?: string | null;
    collection?: Collection | null;
  },
  user: User
): Promise<string | undefined> {
  if (!document.collectionId) {
    return undefined;
  }

  // Both membership associations must be present, as the read policy consults
  // each of them — an unscoped collection would fail the check incorrectly.
  const loaded =
    document.collection?.id === document.collectionId &&
    document.collection.memberships !== undefined &&
    document.collection.groupMemberships !== undefined
      ? document.collection
      : null;

  const collection =
    loaded ??
    (await Collection.findByPk(document.collectionId, {
      userId: user.id,
    }));
  if (!collection || !can(user, "read", collection)) {
    return undefined;
  }

  const structure = await collection.structureFor(user);
  return buildBreadcrumb(document.id, structure, collection.name);
}

/**
 * Resolves breadcrumb strings for a batch of documents in a single pass.
 * Loads the referenced collections that the user can read in one query, then
 * loads each collection's cached documentStructure once.
 *
 * @param ctx - the context with the user performing the action.
 * @param documents - the documents to build breadcrumbs for.
 * @returns a map from document ID to breadcrumb string.
 */
export async function getBreadcrumbsForDocuments(
  ctx: Context,
  documents: { id: string; collectionId?: string | null }[]
): Promise<Map<string, string>> {
  const breadcrumbs = new Map<string, string>();

  const collectionIds = [
    ...new Set(
      documents
        .map((doc) => doc.collectionId)
        .filter((id): id is string => !!id)
    ),
  ];
  if (collectionIds.length === 0) {
    return breadcrumbs;
  }

  const collections = await Collection.findAllWithCtx(ctx, {
    where: { id: collectionIds },
  });

  // Each collection's structure is resolved once, concurrently, and walked
  // once — the same collection is typically shared by many of the documents.
  const byCollection = new Map(
    await Promise.all(
      collections.map(
        async (collection) =>
          [
            collection.id,
            {
              name: collection.name,
              breadcrumbs: buildBreadcrumbMap(
                await collection.structureFor(ctx.auth.user),
                collection.name
              ),
            },
          ] as const
      )
    )
  );

  for (const doc of documents) {
    if (!doc.collectionId) {
      continue;
    }
    const collection = byCollection.get(doc.collectionId);
    if (!collection) {
      continue;
    }
    // A document absent from the structure — a draft, or one added since the
    // structure was cached — is reported at the collection root.
    breadcrumbs.set(
      doc.id,
      collection.breadcrumbs.get(doc.id) ?? collection.name
    );
  }

  return breadcrumbs;
}

/**
 * Resolves public share URLs for a batch of documents. Only published,
 * non-revoked shares are considered, so the returned URLs are always publicly
 * accessible links. Returns no URLs when the user or token cannot read shares,
 * or when sharing is disabled for the workspace.
 *
 * @param user - the user requesting the URLs.
 * @param scopes - the OAuth scopes granted to the access token.
 * @param documentIds - a single document ID or an array of document IDs.
 * @returns a map from document ID to its public share URL.
 */
export async function getPublicShareUrlsForDocuments(
  user: User,
  scopes: string[],
  documentIds: string | string[]
): Promise<Map<string, string>> {
  if (!canReadShares(user, scopes)) {
    return new Map();
  }
  const shares = await Share.getPublicSharesForDocumentIds(
    user.teamId,
    documentIds
  );
  return toShareUrlMap(user, shares);
}

/**
 * Resolves public share URLs for a batch of collections. Only published,
 * non-revoked shares are considered, so the returned URLs are always publicly
 * accessible links. Collections whose documents the user cannot read are
 * skipped.
 *
 * @param user - the user requesting the URLs.
 * @param scopes - the OAuth scopes granted to the access token.
 * @param collections - the collections to look up, loaded with the user's membership.
 * @returns a map from collection ID to its public share URL.
 */
export async function getPublicShareUrlsForCollections(
  user: User,
  scopes: string[],
  collections: Collection[]
): Promise<Map<string, string>> {
  if (!canReadShares(user, scopes)) {
    return new Map();
  }
  const shares = await Share.getPublicSharesForCollectionIds(
    user.teamId,
    collections
      .filter((collection) => can(user, "readDocument", collection))
      .map((collection) => collection.id)
  );
  return toShareUrlMap(user, shares);
}

/**
 * Resolves the public share URL for a single document.
 *
 * @param user - the user requesting the URL.
 * @param scopes - the OAuth scopes granted to the access token.
 * @param documentId - the document ID to look up.
 * @returns the public share URL, or undefined when it is not available.
 */
export async function getPublicShareUrlForDocument(
  user: User,
  scopes: string[],
  documentId: string
): Promise<string | undefined> {
  const map = await getPublicShareUrlsForDocuments(user, scopes, documentId);
  return map.get(documentId);
}

/**
 * Resolves the public share URL for a single collection.
 *
 * @param user - the user requesting the URL.
 * @param scopes - the OAuth scopes granted to the access token.
 * @param collection - the collection to look up, loaded with the user's membership.
 * @returns the public share URL, or undefined when it is not available.
 */
export async function getPublicShareUrlForCollection(
  user: User,
  scopes: string[],
  collection: Collection
): Promise<string | undefined> {
  const map = await getPublicShareUrlsForCollections(user, scopes, [
    collection,
  ]);
  return map.get(collection.id);
}

/**
 * Whether sharing is enabled for the workspace and the token may read shares.
 */
function canReadShares(user: User, scopes: string[]) {
  return (
    user.team.sharing && AuthenticationHelper.canAccess("shares.info", scopes)
  );
}

/**
 * Maps public shares to a lookup of resource ID to canonical share URL, keyed
 * by the share's document or collection ID. Shares the user cannot read are
 * skipped, and the first share wins when more than one points at the same
 * resource.
 */
function toShareUrlMap(user: User, shares: Share[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const share of shares) {
    const key = share.documentId ?? share.collectionId;
    if (!key || map.has(key) || !can(user, "read", share)) {
      continue;
    }
    // canonicalUrl reads the team association, which the unscoped query does
    // not load — supply the already-loaded team.
    share.team = user.team;
    map.set(key, share.canonicalUrl);
  }
  return map;
}

/**
 * Utility function to construct a URL by joining a team URL with a path segment.
 *
 * @param team - the team object containing the base URL.
 * @param input - an object with attributes keys to be joined with the team URL.
 * @returns the combined URL string.
 */
export function pathToUrl(team: Team, input: Record<string, unknown>) {
  const baseUrl = team.url;

  for (const [key, value] of Object.entries(input)) {
    if (["url", "path"].includes(key) && typeof value === "string") {
      // check for existing protocol to avoid double joining
      if (/^https?:\/\//.test(value)) {
        input[key] = value;
      } else {
        input[key] = new URL(value, baseUrl).href;
      }
    }
  }

  return input;
}
