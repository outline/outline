import { isUndefined } from "es-toolkit/compat";
import { z } from "zod";
import { createFilterSchema } from "@shared/helpers/FilterHelper";
import {
  CollectionPermission,
  CollectionStatusFilter,
  FileOperationFormat,
} from "@shared/types";
import { isUrl } from "@shared/utils/urls";
import {
  CollectionValidation,
  DeprecationValidation,
  NavigationLinkValidation,
} from "@shared/validations";
import { Collection } from "@server/models";
import { zodIconType, zodIdType, zodShareIdType } from "@server/utils/zod";
import { ValidateColor, ValidateIndex, ValidateURL } from "@server/validation";
import { BaseSchema, ProsemirrorSchema } from "../schema";

const BaseIdSchema = z.object({
  /** Id of the collection to be updated */
  id: zodIdType(),
});

/** The landing page can be set from description (markdown) or data (rich content), but not both. */
const refineBodyContent = <T extends { description?: unknown; data?: unknown }>(
  body: T
) => isUndefined(body.description) || isUndefined(body.data);

const bodyContentError = {
  error: "Only one of description or data may be provided",
};

export const CollectionsCreateSchema = BaseSchema.extend({
  body: z
    .object({
      name: z.string(),
      color: z
        .string()
        .regex(ValidateColor.regex, { message: ValidateColor.message })
        .nullish(),
      description: z.string().nullish(),
      data: ProsemirrorSchema({ allowEmpty: true }).nullish(),
      permission: z
        .enum(CollectionPermission)
        .nullish()
        .transform((val) => (isUndefined(val) ? null : val)),
      sharing: z.boolean().prefault(true),
      icon: zodIconType().optional(),
      sort: z
        .object({
          field: z.union([z.literal("title"), z.literal("index")]),
          direction: z.union([z.literal("asc"), z.literal("desc")]),
        })
        .prefault(Collection.DEFAULT_SORT),
      index: z
        .string()
        .regex(ValidateIndex.regex, { message: ValidateIndex.message })
        .max(ValidateIndex.maxLength, {
          message: `Must be ${ValidateIndex.maxLength} or fewer characters long`,
        })
        .optional(),
      commenting: z.boolean().nullish(),
      templateManagement: z
        .enum([CollectionPermission.Admin, CollectionPermission.ReadWrite])
        .prefault(CollectionPermission.Admin),
      /** IDs of the users that own the collection */
      ownerIds: z
        .array(z.uuid())
        .max(CollectionValidation.maxOwners)
        .optional(),
    })
    .refine(refineBodyContent, bodyContentError),
});

export type CollectionsCreateReq = z.infer<typeof CollectionsCreateSchema>;

export const CollectionsDuplicateSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    /** New collection name */
    name: z.string().optional(),
  }),
});

export type CollectionsDuplicateReq = z.infer<
  typeof CollectionsDuplicateSchema
>;

export const CollectionsInfoSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    /** Share Id, if available */
    shareId: zodShareIdType().optional(),
  }),
});

export type CollectionsInfoReq = z.infer<typeof CollectionsInfoSchema>;

export const CollectionsDocumentsSchema = BaseSchema.extend({
  body: BaseIdSchema,
});

export type CollectionsDocumentsReq = z.infer<
  typeof CollectionsDocumentsSchema
>;

export const CollectionsImportSchema = BaseSchema.extend({
  body: z.object({
    permission: z
      .enum(CollectionPermission)
      .nullish()
      .transform((val) => (isUndefined(val) ? null : val)),
    attachmentId: z.uuid(),
    /**
     * The format of the upload. Both `json` and `outline-markdown` are
     * routed through the API-import pipeline (see `imports.create`); the
     * `format` field is retained for backwards compatibility with API
     * clients calling this endpoint directly.
     */
    format: z
      .enum([FileOperationFormat.JSON, FileOperationFormat.MarkdownZip])
      .prefault(FileOperationFormat.JSON),
  }),
});

export type CollectionsImportReq = z.infer<typeof CollectionsImportSchema>;

export const CollectionsAddGroupSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    groupId: z.uuid(),
    permission: z.enum(CollectionPermission).optional(),
    /** Whether to notify the group members, defaults to true */
    notify: z.boolean().default(true),
  }),
});

export type CollectionsAddGroupsReq = z.infer<typeof CollectionsAddGroupSchema>;

export const CollectionsRemoveGroupSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    groupId: z.uuid(),
  }),
});

export type CollectionsRemoveGroupReq = z.infer<
  typeof CollectionsRemoveGroupSchema
>;

export const CollectionsAddUserSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    userId: z.uuid(),
    permission: z.enum(CollectionPermission).optional(),
    /** Whether the user is an owner of the collection, owners can manage it */
    owner: z.boolean().optional(),
    /** Whether to notify the added user, defaults to true */
    notify: z.boolean().default(true),
  }),
}).refine(
  (req) =>
    !req.body.owner ||
    req.body.permission === undefined ||
    req.body.permission === CollectionPermission.Admin,
  { message: "Owners must have the manage permission" }
);

export type CollectionsAddUserReq = z.infer<typeof CollectionsAddUserSchema>;

export const CollectionsRemoveUserSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    userId: z.uuid(),
  }),
});

export type CollectionsRemoveUserReq = z.infer<
  typeof CollectionsRemoveUserSchema
>;

export const CollectionsMembershipsSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    query: z.string().optional(),
    permission: z.enum(CollectionPermission).optional(),
  }),
});

export type CollectionsMembershipsReq = z.infer<
  typeof CollectionsMembershipsSchema
>;

export const CollectionsExportSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    format: z
      .enum(FileOperationFormat)
      .prefault(FileOperationFormat.MarkdownZip),
    includeAttachments: z.boolean().prefault(true),
  }),
});

export type CollectionsExportReq = z.infer<typeof CollectionsExportSchema>;

export const CollectionsExportAllSchema = BaseSchema.extend({
  body: z.object({
    format: z
      .enum(FileOperationFormat)
      .prefault(FileOperationFormat.MarkdownZip),
    includeAttachments: z.boolean().prefault(true),
    includePrivate: z.boolean().prefault(true),
  }),
});

export type CollectionsExportAllReq = z.infer<
  typeof CollectionsExportAllSchema
>;

export const CollectionsUpdateSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    /** The reason the collection is archived. */
    deprecatedReason: z
      .string()
      .trim()
      .max(DeprecationValidation.maxReasonLength)
      .nullish(),
    name: z.string().optional(),
    description: z.string().nullish(),
    data: ProsemirrorSchema({ allowEmpty: true }).nullish(),
    icon: zodIconType().nullish(),
    permission: z.enum(CollectionPermission).nullish(),
    color: z
      .string()
      .regex(ValidateColor.regex, { message: ValidateColor.message })
      .nullish(),
    sort: z
      .object({
        field: z.union([z.literal("title"), z.literal("index")]),
        direction: z.union([z.literal("asc"), z.literal("desc")]),
      })
      .optional(),
    sharing: z.boolean().optional(),
    commenting: z.boolean().nullish(),
    templateManagement: z
      .enum([CollectionPermission.Admin, CollectionPermission.ReadWrite])
      .optional(),
    /** IDs of the users that own the collection */
    ownerIds: z.array(z.uuid()).max(CollectionValidation.maxOwners).optional(),
  }).refine(refineBodyContent, bodyContentError),
});

export type CollectionsUpdateReq = z.infer<typeof CollectionsUpdateSchema>;

const collectionListFilter = createFilterSchema({
  name: "string",
  createdAt: "date",
  updatedAt: "date",
  archivedAt: "date",
  createdById: "uuid",
  permission: {
    kind: "string",
    operators: ["eq", "neq", "in", "notIn", "isNull", "isNotNull"],
    values: Object.values(CollectionPermission),
  },
} as const);

export const CollectionsListSchema = BaseSchema.extend({
  body: z.object({
    includeListOnly: z.boolean().prefault(false),

    /**
     * Filter results by collection name.
     * @deprecated use `filters` with field `name` and operator `contains` instead.
     */
    query: z.string().optional(),

    /**
     * Collection statuses to include in results.
     * @deprecated use `filters` with field `archivedAt` instead.
     */
    statusFilter: z.enum(CollectionStatusFilter).array().optional(),

    /** List of filter expressions. Implicit AND between top-level entries. */
    filters: collectionListFilter.FilterListSchema.optional(),
  }),
}).refine(
  (req) =>
    req.body.filters === undefined ||
    (req.body.query === undefined && req.body.statusFilter === undefined),
  {
    message:
      "filters cannot be combined with deprecated parameters query or statusFilter",
  }
);

export type CollectionsListReq = z.infer<typeof CollectionsListSchema>;

export const CollectionsDeleteSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    /** The reason for deleting the collection. */
    reason: z
      .string()
      .trim()
      .max(DeprecationValidation.maxReasonLength)
      .nullish(),
  }),
});

export type CollectionsDeleteReq = z.infer<typeof CollectionsDeleteSchema>;

export const CollectionsArchiveSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    /** The reason for archiving the collection. */
    reason: z
      .string()
      .trim()
      .max(DeprecationValidation.maxReasonLength)
      .nullish(),
  }),
});

export type CollectionsArchiveReq = z.infer<typeof CollectionsArchiveSchema>;

export const CollectionsRestoreSchema = BaseSchema.extend({
  body: BaseIdSchema,
});

export type CollectionsRestoreReq = z.infer<typeof CollectionsRestoreSchema>;

export const CollectionsArchivedSchema = BaseSchema;

export type CollectionsArchivedReq = z.infer<typeof CollectionsArchivedSchema>;

export const CollectionsMoveSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    index: z
      .string()
      .regex(ValidateIndex.regex, { message: ValidateIndex.message })
      .max(ValidateIndex.maxLength, {
        message: `Must be ${ValidateIndex.maxLength} or fewer characters long`,
      }),
  }),
});

export type CollectionsMoveReq = z.infer<typeof CollectionsMoveSchema>;

const LinkTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(NavigationLinkValidation.maxTitleLength);

const LinkUrlSchema = z
  .string()
  .trim()
  .max(NavigationLinkValidation.maxUrlLength)
  .refine((url) => isUrl(url), { message: ValidateURL.message });

/** Links are changed by collection id, so that it can be compared to the parent's. */
const LinkCollectionIdSchema = z.object({
  /** Id of the collection that contains the link. */
  id: z.uuid(),
});

export const CollectionsAddLinkSchema = BaseSchema.extend({
  body: LinkCollectionIdSchema.extend({
    /** Id of the document to add the link below, if any. */
    parentDocumentId: z.uuid().nullish(),
    /** Title of the link. */
    title: LinkTitleSchema,
    /** External url that the link points to. */
    url: LinkUrlSchema,
    /** Position among the siblings, defaults to the end. */
    index: z.number().int().gte(0).optional(),
  }),
});

export type CollectionsAddLinkReq = z.infer<typeof CollectionsAddLinkSchema>;

export const CollectionsUpdateLinkSchema = BaseSchema.extend({
  body: LinkCollectionIdSchema.extend({
    /** Id of the link to update. */
    linkId: z.uuid(),
    /** Title of the link. */
    title: LinkTitleSchema.optional(),
    /** External url that the link points to. */
    url: LinkUrlSchema.optional(),
  }),
});

export type CollectionsUpdateLinkReq = z.infer<
  typeof CollectionsUpdateLinkSchema
>;

export const CollectionsMoveLinkSchema = BaseSchema.extend({
  body: LinkCollectionIdSchema.extend({
    /** Id of the link to move. */
    linkId: z.uuid(),
    /** Id of the new parent document, or null for the root of the collection. */
    parentDocumentId: z.uuid().nullish(),
    /** Position among the new siblings, defaults to the end. */
    index: z.number().int().gte(0).optional(),
  }),
});

export type CollectionsMoveLinkReq = z.infer<typeof CollectionsMoveLinkSchema>;

export const CollectionsRemoveLinkSchema = BaseSchema.extend({
  body: LinkCollectionIdSchema.extend({
    /** Id of the link to remove. */
    linkId: z.uuid(),
  }),
});

export type CollectionsRemoveLinkReq = z.infer<
  typeof CollectionsRemoveLinkSchema
>;
