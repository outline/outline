import { Hour } from "@shared/utils/time";
import type Collection from "@server/models/Collection";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import type { Context } from "@server/types";
import presentUser from "./user";

type Options = {
  /** Whether to render the collection's public fields. */
  isPublic?: boolean;
  /** The root share ID when presenting a shared collection. */
  shareId?: string;
  /** Whether to include the updatedAt timestamp. */
  includeUpdatedAt?: boolean;
  /** Always include the markdown description in the payload. */
  includeText?: boolean;
  /** Always include the data of the collection in the payload. */
  includeData?: boolean;
};

export default async function presentCollection(
  ctx: Context | undefined,
  collection: Collection,
  options: Options = {}
) {
  const asData = !ctx || Number(ctx?.headers["x-api-version"] ?? 0) >= 3;

  const includeData =
    options.includeData !== false && (asData || options.includeData);
  const includeText = !asData || options.includeText;

  const data =
    includeData || (includeText && options.isPublic)
      ? await DocumentHelper.toJSON(
          collection,
          options.isPublic
            ? {
                signedUrls: Hour.seconds,
                teamId: collection.teamId,
                removeMarks: ["comment"],
                removeMentionUserIds: true,
                internalUrlBase: `/s/${options.shareId}`,
              }
            : undefined
        )
      : undefined;

  const res: Record<string, unknown> = {
    id: collection.id,
    url: collection.path,
    urlId: collection.urlId,
    name: collection.name,
    data: includeData ? data : undefined,
    description: !includeText
      ? undefined
      : data && options.isPublic && collection.description
        ? await DocumentHelper.toMarkdown(data, { includeTitle: false })
        : collection.description,
    sort: collection.sort,
    icon: collection.icon,
    color: collection.color,
    createdAt: collection.createdAt,
    updatedAt: collection.updatedAt,
    archivedBy: undefined,
  };

  if (options.isPublic && !options.includeUpdatedAt) {
    delete res.updatedAt;
  }

  if (!options.isPublic) {
    res.index = collection.index;
    res.sharing = collection.sharing;
    res.commenting = collection.commenting;
    res.templateManagement = collection.templateManagement;
    res.permission = collection.permission;
    res.ownerId = collection.ownerId;
    res.ownerIds = collection.ownerIds ?? [];
    res.deletedAt = collection.deletedAt;
    res.archivedAt = collection.archivedAt;
    res.deprecatedReason = collection.deprecatedReason;
    res.archivedBy =
      collection.archivedBy && presentUser(collection.archivedBy);
    res.sourceMetadata = collection.sourceMetadata
      ? {
          externalId: collection.sourceMetadata.externalId,
          externalName: collection.sourceMetadata.externalName,
          createdByName: collection.sourceMetadata.createdByName,
        }
      : undefined;
  }

  return res;
}
