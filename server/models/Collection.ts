import fractionalIndex from "fractional-index";
import { find, findIndex, isNil, keyBy, remove, uniq } from "es-toolkit/compat";
import type {
  CountOptions,
  Identifier,
  Transaction,
  WhereOptions,
  DestroyOptions,
  FindOptions,
  NonNullFindOptions,
  InferAttributes,
  InferCreationAttributes,
} from "sequelize";
import {
  EmptyResultError,
  type CreateOptions,
  type UpdateOptions,
  type ScopeOptions,
  type SaveOptions,
  Op,
} from "sequelize";
import {
  Sequelize,
  Table,
  Column,
  Unique,
  IsIn,
  Default,
  BeforeValidate,
  BeforeSave,
  AfterCreate,
  HasMany,
  BelongsToMany,
  BelongsTo,
  ForeignKey,
  Scopes,
  DataType,
  Length as SimpleLength,
  BeforeDestroy,
  IsDate,
  AllowNull,
  BeforeCreate,
  BeforeUpdate,
  DefaultScope,
  AfterSave,
  AfterUpdate,
} from "sequelize-typescript";
import type {
  CollectionSort,
  ImportableIntegrationService,
  ProsemirrorData,
  SourceMetadata,
  NavigationNode,
} from "@shared/types";
import { CollectionPermission, NavigationNodeType } from "@shared/types";
import {
  findNavigationNode,
  insertNavigationNode,
  moveNavigationNode,
  removeNavigationNode,
  updateNavigationNode,
  sortNavigationNodes,
} from "@shared/utils/collections";
import slugify from "@server/utils/slugify";
import {
  CollectionValidation,
  DeprecationValidation,
} from "@shared/validations";
import { parser } from "@server/editor";
import { ValidationError } from "@server/errors";
import type { Context } from "@server/types";
import { toHookContext, type HookContextFields } from "@server/context";
import { LockHelper } from "@server/storage/LockHelper";
import { afterCommit } from "@server/storage/transaction";
import { CacheHelper } from "@server/utils/CacheHelper";
import { RedisPrefixHelper } from "@server/utils/RedisPrefixHelper";
import removeIndexCollision from "@server/utils/removeIndexCollision";
import { generateUrlId } from "@server/utils/url";
import { ValidateIndex } from "@server/validation";
import Document from "./Document";
import FileOperation from "./FileOperation";
import Group from "./Group";
import GroupMembership from "./GroupMembership";
import GroupUser from "./GroupUser";
import Import from "./Import";
import Pin from "./Pin";
import Team from "./Team";
import User from "./User";
import UserMembership from "./UserMembership";
import type { HookContext } from "./base/Model";
import ParanoidModel from "./base/ParanoidModel";
import { DocumentHelper } from "./helpers/DocumentHelper";
import {
  ownerChanges,
  resolveOwnerIds as resolveRequestedOwnerIds,
  validateOwnerIds,
} from "./helpers/owners";
import IsHexColor from "./validators/IsHexColor";
import Length from "./validators/Length";
import NotContainsUrl from "./validators/NotContainsUrl";

type AdditionalFindOptions = {
  userId?: string;
  includeDocumentStructure?: boolean;
  includeOwner?: boolean;
  includeArchivedBy?: boolean;
  rejectOnEmpty?: boolean | Error;
};

type TeamLookupOptions = Omit<
  FindOptions<Collection> & AdditionalFindOptions,
  "userId" | "transaction"
> & {
  /** Disable membership joins for row locks that only need the collection. */
  includeMemberships?: boolean;
};

@DefaultScope(() => ({
  attributes: {
    exclude: ["documentStructure"],
  },
}))
@Scopes(() => ({
  withAllMemberships: {
    include: [
      {
        model: UserMembership,
        as: "memberships",
        required: false,
      },
      {
        model: GroupMembership,
        as: "groupMemberships",
        required: false,
        // use of "separate" property: sequelize breaks when there are
        // nested "includes" with alternating values for "required"
        // see https://github.com/sequelize/sequelize/issues/9869
        separate: true,
        // include for groups that are members of this collection,
        // of which userId is a member of, resulting in:
        // GroupMembership [inner join] Group [inner join] GroupUser [where] userId
        include: [
          {
            model: Group,
            as: "group",
            required: true,
            include: [
              {
                model: GroupUser,
                as: "groupUsers",
                required: true,
              },
            ],
          },
        ],
      },
    ],
  },
  withUser: () => ({
    include: [
      {
        model: User,
        required: true,
        as: "user",
      },
    ],
  }),
  withArchivedBy: () => ({
    include: [
      {
        association: "archivedBy",
      },
    ],
  }),
  withDocumentStructure: () => ({
    attributes: {
      // resets to include the documentStructure column
      exclude: [],
    },
  }),
  withMembership: (userId: string) => {
    if (!userId) {
      return {};
    }

    return {
      include: [
        {
          association: "memberships",
          where: {
            userId,
          },
          required: false,
        },
        {
          model: GroupMembership,
          as: "groupMemberships",
          required: false,
          // use of "separate" property: sequelize breaks when there are
          // nested "includes" with alternating values for "required"
          // see https://github.com/sequelize/sequelize/issues/9869
          separate: true,
          // include for groups that are members of this collection,
          // of which userId is a member of, resulting in:
          // CollectionGroup [inner join] Group [inner join] GroupUser [where] userId
          include: [
            {
              model: Group,
              as: "group",
              required: true,
              include: [
                {
                  model: GroupUser,
                  as: "groupUsers",
                  required: true,
                  where: {
                    userId,
                  },
                },
              ],
            },
          ],
        },
      ],
    };
  },
}))
@Table({ tableName: "collections", modelName: "collection" })
class Collection extends ParanoidModel<
  InferAttributes<Collection>,
  Partial<InferCreationAttributes<Collection>>
> {
  /** Explicitly looks up a collection without a team constraint for public shares. */
  static readonly unsafeFindByPk = Collection.findByPk.bind(Collection);

  @SimpleLength({
    min: 10,
    max: 10,
    msg: `urlId must be 10 characters`,
  })
  @Unique
  @Column(DataType.STRING)
  urlId: string;

  @NotContainsUrl
  @Length({
    max: CollectionValidation.maxNameLength,
    msg: `name must be ${CollectionValidation.maxNameLength} characters or less`,
  })
  @Column(DataType.STRING)
  name: string;

  /**
   * The content of the collection as Markdown.
   *
   * @deprecated Use `content` instead, or `DocumentHelper.toMarkdown` if exporting lossy markdown.
   * This column will be removed in a future migration.
   */
  @Length({
    max: CollectionValidation.maxDescriptionLength,
    msg: `description must be ${CollectionValidation.maxDescriptionLength} characters or less`,
  })
  @Column(DataType.STRING)
  description: string | null;

  /** The reason this collection is archived. */
  @Length({ max: DeprecationValidation.maxReasonLength })
  @Column(DataType.TEXT)
  deprecatedReason: string | null;

  /**
   * The content of the collection as JSON, this is a snapshot at the last time the state was saved.
   */
  @Column(DataType.JSONB)
  content: ProsemirrorData | null;

  /** An icon (or) emoji to use as the collection icon. */
  @Column(DataType.STRING)
  icon: string | null;

  /** The color of the icon. */
  @IsHexColor
  @Column(DataType.STRING)
  color: string | null;

  @Length({
    max: ValidateIndex.maxLength,
    msg: `index must be ${ValidateIndex.maxLength} characters or less`,
  })
  @Column(DataType.STRING)
  index: string | null;

  @IsIn([Object.values(CollectionPermission)])
  @Column(DataType.STRING)
  permission: CollectionPermission | null;

  @Default(null)
  @Column(DataType.JSONB)
  documentStructure: NavigationNode[] | null;

  @Default(true)
  @Column(DataType.BOOLEAN)
  sharing: boolean;

  @Default({ field: "title", direction: "asc" })
  @Column({
    type: DataType.JSONB,
    validate: {
      isSort(value: CollectionSort) {
        if (
          typeof value !== "object" ||
          !value.direction ||
          !value.field ||
          Object.keys(value).length !== 2
        ) {
          throw new Error("Sort must be an object with field,direction");
        }

        if (!["asc", "desc"].includes(value.direction)) {
          throw new Error("Sort direction must be one of asc,desc");
        }

        if (!["title", "index"].includes(value.field)) {
          throw new Error("Sort field must be one of title,index");
        }
      },
    },
  })
  sort: CollectionSort;

  /** Whether the collection is archived, and if so when. */
  @IsDate
  @Column(DataType.DATE)
  archivedAt: Date | null;

  /** The minimum permission level required to manage templates in this collection. */
  @IsIn([[CollectionPermission.Admin, CollectionPermission.ReadWrite]])
  @Default(CollectionPermission.Admin)
  @Column(DataType.STRING)
  templateManagement: CollectionPermission;

  /** Allows the configuration of commenting per collection. */
  @AllowNull(true)
  @Default(null)
  @Column(DataType.BOOLEAN)
  commenting: boolean | null;

  @AllowNull
  @Column(DataType.JSONB)
  sourceMetadata: SourceMetadata | null;

  // getters

  /** The frontend path to this collection. */
  get path(): string {
    return Collection.getPath({
      name: this.name,
      urlId: this.urlId,
    });
  }

  /**
   * Returns the frontend path for a collection.
   *
   * @param name The collection name.
   * @param urlId The collection URL ID.
   * @returns the frontend path for the collection.
   */
  static getPath({ name, urlId }: { name: string; urlId: string }): string {
    if (!name) {
      return `/collection/untitled-${urlId}`;
    }
    const slugifiedName = slugify(name);
    if (!slugifiedName) {
      return `/collection/untitled-${urlId}`;
    }
    return `/collection/${slugifiedName}-${urlId}`;
  }

  /**
   * Whether this collection is considered active or not. A collection is active if
   * it has not been archived or deleted.
   *
   * @returns boolean
   */
  get isActive(): boolean {
    return !this.archivedAt && !this.deletedAt;
  }

  // hooks

  @BeforeValidate
  static async onBeforeValidate(model: Collection) {
    model.urlId = model.urlId || generateUrlId();
  }

  @BeforeSave
  static async onBeforeSave(model: Collection) {
    const descriptionChanged = model.changed("description");
    const contentChanged = model.changed("content");

    if (descriptionChanged && !contentChanged) {
      model.content = model.description
        ? (parser.parse(model.description)?.toJSON() ?? null)
        : null;
    } else if (contentChanged && !descriptionChanged) {
      model.description = model.content
        ? await DocumentHelper.toMarkdown(model, { includeTitle: false })
        : null;
    } else if (!model.content) {
      model.content = await DocumentHelper.toJSON(model);
    }
  }

  @AfterSave
  static async cacheDocumentStructure(
    model: Collection,
    options: SaveOptions<Collection>
  ) {
    if (model.changed("documentStructure")) {
      const setData = () =>
        CacheHelper.setData(
          RedisPrefixHelper.getCollectionDocumentsKey(model.id),
          model.documentStructure,
          Collection.DOCUMENT_STRUCTURE_CACHE_TTL
        );

      await afterCommit(options.transaction, setData);
    }
  }

  @BeforeDestroy
  static async checkLastCollection(model: Collection, options: DestroyOptions) {
    await LockHelper.acquire(
      model.sequelize,
      `collections:${model.teamId}`,
      options.transaction
    );

    const total = await this.count({
      where: {
        teamId: model.teamId,
        ownerId: null,
      },
      transaction: options.transaction,
    });
    if (total === 1) {
      throw ValidationError("Cannot delete last collection");
    }
  }

  @BeforeDestroy
  static async deleteDocuments(model: Collection, ctx: HookContextFields) {
    // Archived documents are included so they stay restorable from the trash.
    const where = {
      teamId: model.teamId,
      collectionId: model.id,
    };

    // The bulk update below skips the Document destroy hook, so pins are removed here.
    const documents = await Document.unsafeFindAll({
      scope: "published",
      attributes: ["id"],
      where,
      transaction: ctx.transaction,
    });
    const pinOptions = {
      ...ctx,
      where: { documentId: documents.map((document) => document.id) },
      individualHooks: true,
      event: { publish: true },
    };
    await Pin.destroy(pinOptions);

    // A bulk update rather than a destroy per document, so `deletedById` is
    // written here instead of by the hook on ParanoidModel.
    await Document.update(
      {
        lastModifiedById: ctx.auth.user.id,
        deletedById: ctx.auth.user.id,
        deletedAt: new Date(),
      },
      {
        transaction: ctx.transaction,
        where,
      }
    );
  }

  @BeforeCreate
  static async setIndex(model: Collection, options: CreateOptions<Collection>) {
    if (model.index) {
      model.index = await removeIndexCollision(model.teamId, model.index, {
        transaction: options.transaction,
      });
      return;
    }

    const firstCollectionForTeam = await this.findOne({
      where: {
        teamId: model.teamId,
      },
      order: [
        // using LC_COLLATE:"C" because we need byte order to drive the sorting
        Sequelize.literal('"collection"."index" collate "C"'),
        ["updatedAt", "DESC"],
      ],
      transaction: options.transaction,
    });

    model.index = fractionalIndex(null, firstCollectionForTeam?.index ?? null);
  }

  @AfterCreate
  static async onAfterCreate(
    model: Collection,
    options: { transaction: Transaction }
  ) {
    const existing = await UserMembership.findOne({
      where: {
        collectionId: model.id,
        userId: model.createdById,
      },
      transaction: options.transaction,
    });

    if (existing) {
      return existing;
    }

    const membership = await UserMembership.create(
      {
        collectionId: model.id,
        userId: model.createdById,
        permission: CollectionPermission.Admin,
        createdById: model.createdById,
      },
      {
        transaction: options.transaction,
        hooks: false,
      }
    );

    // The membership is created without hooks, so clear the cache here.
    await afterCommit(options.transaction, () =>
      CacheHelper.removeData(
        RedisPrefixHelper.getUserCollectionIdsKey(model.createdById)
      )
    );

    return membership;
  }

  @BeforeUpdate
  static checkPersonal(model: Collection) {
    if (!model.ownerId) {
      return;
    }
    if (model.changed("name")) {
      throw ValidationError("A personal collection cannot be renamed");
    }
    if (model.changed("permission") && model.permission) {
      throw ValidationError("A personal collection must stay private");
    }
  }

  @BeforeUpdate
  static async checkIndex(
    model: Collection,
    options: UpdateOptions<Collection>
  ) {
    if (
      (model.index && model.changed("index")) ||
      (!model.archivedAt && model.changed("archivedAt"))
    ) {
      model.index = await removeIndexCollision(model.teamId, model.index!, {
        transaction: options.transaction,
      });
    }
  }

  @BeforeUpdate
  static async publishPermissionChangedEvent(
    model: Collection,
    ctx: HookContextFields
  ) {
    const privacyChanged = model.previous("permission") !== model.permission;
    const sharingChanged = model.previous("sharing") !== model.sharing;

    if (privacyChanged || sharingChanged) {
      await this.insertEvent("permission_changed", model, {
        ...ctx,
        event: { publish: true },
      });
    }
  }

  @AfterUpdate
  static async publishOwnerEvents(model: Collection, ctx: HookContextFields) {
    if (!model.changed("ownerIds")) {
      return;
    }

    const changes = ownerChanges(
      model.previous("ownerIds") ?? [],
      model.ownerIds ?? []
    );

    for (const { name, userId } of changes) {
      const hookContext = {
        ...ctx,
        event: { name, userId, publish: true },
      } as HookContext;
      await this.insertEvent(name, model, hookContext);
    }
  }

  // associations

  @BelongsTo(() => FileOperation, "importId")
  import: FileOperation | null;

  @ForeignKey(() => FileOperation)
  @Column(DataType.UUID)
  importId: string | null;

  @BelongsTo(() => Import, "apiImportId")
  apiImport: Import<ImportableIntegrationService> | null;

  @ForeignKey(() => Import)
  @Column(DataType.UUID)
  apiImportId: string | null;

  @BelongsTo(() => User, "archivedById")
  archivedBy?: User | null;

  @AllowNull
  @ForeignKey(() => User)
  @Column(DataType.UUID)
  archivedById?: string | null;

  /** The user that owns this collection, if it is a personal collection. */
  @BelongsTo(() => User, "ownerId")
  owner?: User | null;

  /**
   * The ID of the user that owns this collection when it is a personal
   * collection, not to be confused with `ownerIds`.
   */
  @AllowNull
  @ForeignKey(() => User)
  @Column(DataType.UUID)
  ownerId: string | null;

  /** An array of user IDs that are responsible for this collection. */
  @Default([])
  @Column(DataType.ARRAY(DataType.UUID))
  ownerIds: string[];

  @HasMany(() => Document, "collectionId")
  documents: Document[];

  @HasMany(() => UserMembership, "collectionId")
  memberships: UserMembership[];

  @HasMany(() => GroupMembership, "collectionId")
  groupMemberships: GroupMembership[];

  @BelongsToMany(() => User, () => UserMembership)
  users: User[];

  @BelongsToMany(() => Group, () => GroupMembership)
  groups: Group[];

  @BelongsTo(() => User, "createdById")
  user: User;

  @ForeignKey(() => User)
  @Column(DataType.UUID)
  createdById: string;

  @BelongsTo(() => Team, "teamId")
  team: Team;

  @ForeignKey(() => Team)
  @Column(DataType.UUID)
  teamId: string;

  static DEFAULT_SORT: { field: "title" | "index"; direction: "asc" | "desc" } =
    {
      field: "index",
      direction: "asc",
    };

  static DOCUMENT_STRUCTURE_CACHE_TTL = 60;

  /**
   * Returns an array of unique userIds that are members of a collection,
   * either via group or direct membership.
   *
   * @param collectionId
   * @param permission optional permission filter
   *
   * @returns userIds
   */
  static async membershipUserIds(
    collectionId: string,
    permission?: CollectionPermission
  ) {
    const collection = await this.scope("withAllMemberships").findOne({
      where: { id: collectionId },
      attributes: ["id"],
      include: [
        {
          association: "memberships",
          required: false,
          ...(permission ? { where: { permission } } : {}),
          separate: true,
        },
        {
          association: "groupMemberships",
          required: false,
          ...(permission ? { where: { permission } } : {}),
          separate: true,
        },
      ],
    });

    if (!collection) {
      return [];
    }

    const groupMemberships = collection.groupMemberships
      .map((gm) => gm.group.groupUsers)
      .flat();
    const membershipUserIds = [
      ...groupMemberships,
      ...collection.memberships,
    ].map((membership) => membership.userId);
    return uniq(membershipUserIds);
  }

  /**
   * Finds a collection in the actor’s team and loads their memberships by default.
   * Callers must still authorize the requested action.
   *
   * @param ctx the authenticated context and transaction.
   * @param id the UUID or slug.
   * @param options additional filters and loading options.
   * @returns the matching collection or null.
   * @throws if rejectOnEmpty is set and no collection matches.
   */
  static async findByPkWithCtx(
    ctx: Context,
    id: Identifier,
    options: TeamLookupOptions & { rejectOnEmpty: true | Error }
  ): Promise<Collection>;
  static async findByPkWithCtx(
    ctx: Context,
    id: Identifier,
    options?: TeamLookupOptions
  ): Promise<Collection | null>;
  static async findByPkWithCtx(
    ctx: Context,
    id: Identifier,
    options: TeamLookupOptions = {}
  ): Promise<Collection | null> {
    const { includeMemberships = true, ...findOptions } = options;
    return this.findByIdentifier(
      id,
      {
        ...findOptions,
        userId: includeMemberships ? ctx.auth.user.id : undefined,
        transaction: ctx.transaction,
      },
      ctx
    );
  }

  /**
   * Finds a collection by UUID or slug without a team constraint.
   *
   * @param id the UUID or slug.
   * @param options the loading options.
   * @returns the matching collection or null.
   * @throws if rejectOnEmpty is set and no collection matches.
   */
  static async findByPk(
    id: Identifier,
    options?: NonNullFindOptions<Collection> & AdditionalFindOptions
  ): Promise<Collection>;
  static async findByPk(
    id: Identifier,
    options?: FindOptions<Collection> & AdditionalFindOptions
  ): Promise<Collection | null>;
  static async findByPk(
    id: Identifier,
    options: FindOptions<Collection> & AdditionalFindOptions = {}
  ): Promise<Collection | null> {
    return this.findByIdentifier(id, options);
  }

  /**
   * Returns the ids of the collections whose documents the user can read. The
   * result is cached briefly, and the membership hooks clear the cache.
   *
   * @param user the user.
   * @param options find options, set `skipCache` to bypass the cache.
   * @returns a promise that resolves to the collection ids.
   */
  static async accessibleIds(
    user: User,
    options: FindOptions<Collection> & { skipCache?: boolean } = {}
  ): Promise<string[]> {
    const { skipCache, ...findOptions } = options;
    const hasOptions =
      findOptions.transaction ||
      findOptions.paranoid === false ||
      findOptions.lock;

    const fetchCollectionIds = async () => {
      const collectionStubs = await this.findAll({
        attributes: ["id"],
        where: {
          teamId: user.teamId,
          // Only the owner can access a personal collection.
          ownerId: {
            [Op.or]: [{ [Op.is]: null }, { [Op.eq]: user.id }],
          },
          [Op.or]: [
            ...(user.isGuest
              ? []
              : [
                  {
                    permission: {
                      [Op.in]: Object.values(CollectionPermission),
                    },
                  },
                ]),
            {
              "$memberships.id$": { [Op.ne]: null },
            },
            {
              "$groupMemberships.id$": { [Op.ne]: null },
            },
          ],
        },
        include: [
          {
            association: "memberships",
            attributes: [],
            required: false,
            where: {
              userId: user.id,
            },
          },
          {
            association: "groupMemberships",
            attributes: [],
            required: false,
            include: [
              {
                association: "group",
                attributes: [],
                required: true,
                include: [
                  {
                    association: "groupUsers",
                    attributes: [],
                    required: true,
                    where: {
                      userId: user.id,
                    },
                  },
                ],
              },
            ],
          },
        ],
        paranoid: true,
        ...findOptions,
      });

      return Array.from(new Set(collectionStubs.map((c) => c.id)));
    };

    if (hasOptions || skipCache) {
      return fetchCollectionIds();
    }

    return (
      (await CacheHelper.getDataOrSet<string[]>(
        RedisPrefixHelper.getUserCollectionIdsKey(user.id),
        fetchCollectionIds,
        10
      )) ?? []
    );
  }

  /**
   * Returns the condition that limits a collection query to the collections
   * whose documents the user can read.
   *
   * @param user the user that reads the collections.
   * @param options.transaction the transaction to read in.
   * @returns a promise that resolves to the where condition.
   */
  static async accessibleWhere(
    user: User,
    options: { transaction?: Transaction | null } = {}
  ): Promise<WhereOptions<Collection>> {
    return {
      teamId: user.teamId,
      id: await this.accessibleIds(user, { transaction: options.transaction }),
    };
  }

  /**
   * Finds the collections that match the options and that the user in the
   * context can read. The memberships of the user are loaded, so that
   * policies can be presented for the collections.
   *
   * @param ctx the context with the user and the transaction.
   * @param options the find options.
   * @returns a promise that resolves to the collections.
   */
  static async findAllWithCtx(
    ctx: Context,
    options: FindOptions<Collection> & { includeArchivedBy?: boolean } = {}
  ): Promise<Collection[]> {
    const { includeArchivedBy, ...findOptions } = options;
    const transaction = findOptions.transaction ?? ctx.transaction;

    return this.scope([
      // Named scopes replace the default scope, so it is applied explicitly.
      "defaultScope",
      { method: ["withMembership", ctx.auth.user.id] },
      ...(includeArchivedBy ? ["withArchivedBy"] : []),
    ]).findAll({
      ...findOptions,
      transaction,
      where: {
        [Op.and]: [
          findOptions.where ?? {},
          await this.accessibleWhere(ctx.auth.user, { transaction }),
        ],
      },
    });
  }

  /**
   * Counts the collections that match the options and that the user in the
   * context can read.
   *
   * @param ctx the context with the user and the transaction.
   * @param options the count options.
   * @returns a promise that resolves to the number of collections.
   */
  static async countWithCtx(
    ctx: Context,
    options: Omit<CountOptions<Collection>, "group"> = {}
  ): Promise<number> {
    const transaction = options.transaction ?? ctx.transaction;

    return this.count({
      ...options,
      transaction,
      where: {
        [Op.and]: [
          options.where ?? {},
          await this.accessibleWhere(ctx.auth.user, { transaction }),
        ],
      },
    });
  }

  /**
   * Find the first collection that the specified user has access to.
   *
   * @param user User to find the collection for
   * @param options Additional options for the query
   * @returns collection First collection in the sidebar order
   */
  static async findFirstCollectionForUser(
    user: User,
    options: FindOptions = {}
  ) {
    return this.findOne({
      where: {
        ownerId: null,
        [Op.and]: [
          await this.accessibleWhere(user, {
            transaction: options.transaction,
          }),
        ],
      },
      order: [
        // using LC_COLLATE:"C" because we need byte order to drive the sorting
        Sequelize.literal('"collection"."index" collate "C"'),
        ["updatedAt", "DESC"],
      ],
      ...options,
    });
  }

  /**
   * Find the personal collection of a user, with the memberships of the user
   * loaded.
   *
   * @param user The user that owns the collection.
   * @param options Additional options for the query.
   * @returns the personal collection, or null if the user has none.
   */
  static async findPersonal(
    user: User,
    options: Omit<FindOptions<Collection>, "where"> = {}
  ) {
    return this.scope([
      "defaultScope",
      { method: ["withMembership", user.id] },
    ]).findOne({
      ...options,
      where: {
        teamId: user.teamId,
        ownerId: user.id,
      },
    });
  }

  /**
   * Find the personal collection of the user in the context, and create it if
   * the user does not have one yet. The caller must authorize the creation.
   *
   * @param ctx The request context with the acting user and a transaction.
   * @returns the personal collection of the user.
   */
  static async findOrCreatePersonal(ctx: Context): Promise<Collection> {
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const existing = await this.findPersonal(user, { transaction });
    if (existing) {
      return existing;
    }

    await LockHelper.acquire(
      this.sequelize!,
      `collections:personal:${user.teamId}:${user.id}`,
      transaction
    );

    const locked = await this.findPersonal(user, { transaction });
    if (locked) {
      return locked;
    }

    const collection = await this.createWithCtx(ctx, {
      name: "Personal",
      teamId: user.teamId,
      createdById: user.id,
      ownerId: user.id,
      permission: null,
    });

    return this.findByPk(collection.id, {
      userId: user.id,
      transaction,
      rejectOnEmpty: true,
    });
  }

  /**
   * Convenience method to return if a collection is considered private.
   * This means that a membership is required to view it rather than just being
   * a workspace member.
   *
   * @returns boolean
   */
  get isPrivate() {
    return !this.permission;
  }

  /**
   * Whether this collection is the personal collection of a user. A personal
   * collection is private and only its owner can see or manage it.
   *
   * @returns boolean
   */
  get isPersonal() {
    return !!this.ownerId;
  }

  /**
   * Returns the collection's documentStructure via cache, populating it on
   * miss. The cache is kept fresh by this model's save hooks, so callers
   * should prefer this over re-fetching the column directly.
   *
   * @returns the cached documentStructure, or null when the collection has none.
   */
  getCachedDocumentStructure = async (): Promise<NavigationNode[] | null> => {
    const result = await CacheHelper.getDataOrSet<NavigationNode[] | null>(
      RedisPrefixHelper.getCollectionDocumentsKey(this.id),
      async () =>
        (
          await (this.constructor as typeof Collection).findByPk(this.id, {
            attributes: ["documentStructure"],
            includeDocumentStructure: true,
            rejectOnEmpty: true,
          })
        ).documentStructure,
      Collection.DOCUMENT_STRUCTURE_CACHE_TTL
    );
    return result ?? null;
  };

  getDocumentTree = (documentId: string): NavigationNode | null => {
    if (!this.documentStructure) {
      return null;
    }

    let result!: NavigationNode | undefined;

    const loopChildren = (documents: NavigationNode[]) => {
      if (result) {
        return;
      }

      documents.forEach((document) => {
        if (result) {
          return;
        }

        if (document.id === documentId) {
          result = document;
        } else {
          loopChildren(document.children);
        }
      });
    };

    // Technically, sorting the children is presenter-layer work...
    // but the only place it's used passes straight into an API response
    // so the extra indirection is not worthwhile
    loopChildren(this.documentStructure);

    // if the document is a draft loopChildren will not find it in the structure
    if (!result) {
      return null;
    }

    return {
      ...result,
      children: sortNavigationNodes(result.children, this.sort),
    };
  };

  /**
   * Returns the navigation tree of the collection that a viewer gets. Each
   * tree that is sent in a response or copied for a user must come from this
   * method. It uses the loaded structure when present, otherwise the cache.
   *
   * @param viewer the user that gets the tree, or null for an anonymous
   * viewer of a public share.
   * @param options.documentId return only the subtree of this document.
   * @param options.transaction the transaction to read in.
   * @returns a promise that resolves to the tree, or an empty array.
   */
  structureFor = async (
    viewer: User | null,
    options: { documentId?: string; transaction?: Transaction } = {}
  ): Promise<NavigationNode[]> => {
    if (options.documentId) {
      const node = this.getDocumentTree(options.documentId);
      return node ? [node] : [];
    }

    // The attribute guard throws on access when the column was not loaded.
    if ("documentStructure" in this.dataValues) {
      return this.documentStructure ?? [];
    }

    return (await this.getCachedDocumentStructure()) ?? [];
  };

  /**
   * Validate and assign the owners of the collection, without saving. The caller
   * must authorize the change before calling this.
   *
   * @param ctx the API context containing the acting user.
   * @param ownerIds the requested owner IDs.
   * @returns a promise that resolves once the owners are assigned.
   * @throws ValidationError when any of the owners are not valid.
   */
  setOwnerIds = async (ctx: Context, ownerIds: string[]): Promise<void> => {
    const nextOwnerIds = await resolveRequestedOwnerIds(
      ctx,
      this.ownerIds ?? [],
      ownerIds,
      CollectionValidation.maxOwners
    );
    if (nextOwnerIds) {
      this.ownerIds = nextOwnerIds;
    }
  };

  /**
   * Add a user as an owner of the collection, and give them the manage
   * permission.
   *
   * @param ctx the API context containing the acting user and transaction.
   * @param userId the ID of the user to add.
   * @returns a promise that resolves once the owner is saved.
   * @throws ValidationError when the user cannot be an owner.
   */
  addOwner = async (ctx: Context, userId: string): Promise<void> => {
    const ownerIds = await this.lockOwnerIds(ctx);

    // Validate the user also when they are already an owner, their role may have changed.
    const nextOwnerIds = await validateOwnerIds(
      ctx,
      [...ownerIds, userId],
      ownerIds.filter((id) => id !== userId),
      CollectionValidation.maxOwners
    );

    if (!ownerIds.includes(userId)) {
      this.ownerIds = nextOwnerIds;
      await this.saveWithCtx(ctx, { silent: true });
    }

    await this.grantOwnerAccess(ctx, [userId]);
  };

  /**
   * Remove a user from the owners of the collection. Their access to the
   * collection does not change.
   *
   * @param ctx the API context containing the acting user and transaction.
   * @param userId the ID of the user to remove.
   * @returns a promise that resolves once the owner is removed.
   */
  removeOwner = async (ctx: Context, userId: string): Promise<void> => {
    if (!this.ownerIds?.includes(userId)) {
      return;
    }

    const ownerIds = await this.lockOwnerIds(ctx);
    if (!ownerIds.includes(userId)) {
      return;
    }

    this.ownerIds = ownerIds.filter((id) => id !== userId);
    await this.saveWithCtx(ctx, { silent: true });
  };

  /**
   * Give users the manage permission on the collection, used when they are
   * made owners.
   *
   * @param ctx the API context containing the acting user and transaction.
   * @param userIds the IDs of the owners.
   * @returns a promise that resolves once the memberships are saved.
   */
  grantOwnerAccess = async (ctx: Context, userIds: string[]): Promise<void> => {
    const { user } = ctx.auth;
    const { transaction } = ctx;

    for (const userId of userIds) {
      const membership = await UserMembership.findOneForUpdate(
        { userId, collectionId: this.id },
        { transaction }
      );

      if (!membership) {
        await UserMembership.createWithCtx(ctx, {
          userId,
          collectionId: this.id,
          permission: CollectionPermission.Admin,
          createdById: user.id,
        });
        continue;
      }

      membership.permission = CollectionPermission.Admin;
      if (membership.changed()) {
        await membership.save(toHookContext(ctx));
      }
    }
  };

  /**
   * Archives the collection and all of its non-archived documents. The
   * collection's `archivedAt` and `archivedBy` are set to now and the acting
   * user respectively, and child documents inherit the same `archivedAt`.
   *
   * @param ctx - the context, including the acting user and optional transaction.
   * @returns the updated collection.
   */
  archiveWithCtx = async (ctx: Context) => {
    const { transaction } = ctx;
    const { user } = ctx.auth;

    this.archivedAt = new Date();
    this.archivedById = user.id;
    this.archivedBy = user;

    await this.saveWithCtx(ctx, undefined, { name: "archive" });

    await Document.update(
      {
        lastModifiedById: user.id,
        archivedAt: this.archivedAt,
      },
      {
        where: {
          teamId: this.teamId,
          collectionId: this.id,
          archivedAt: { [Op.is]: null },
        },
        transaction,
      }
    );

    return this;
  };

  /**
   * Updates the reason for archiving the collection.
   *
   * @param ctx the context, including the acting user and transaction.
   * @param reason the reason to save, or null to clear it.
   * @returns the updated collection.
   * @throws ValidationError if the collection is no longer archived.
   */
  updateDeprecatedReason = async (ctx: Context, reason: string | null) => {
    const { transaction } = ctx;

    if (transaction) {
      await Collection.unscoped().findOne({
        attributes: ["id"],
        where: { id: this.id },
        transaction,
        lock: transaction.LOCK.NO_KEY_UPDATE,
        rejectOnEmpty: true,
      });
    }

    await this.reload({ transaction });
    if (!this.archivedAt || this.deletedAt) {
      throw ValidationError("The collection must be archived");
    }

    this.deprecatedReason = reason?.trim() || null;
    if (this.changed("deprecatedReason")) {
      await this.saveWithCtx(ctx, { silent: true });
    }
    return this;
  };

  /**
   * Removes a document from this collection's structure and soft deletes it
   * along with all of its descendants.
   *
   * @param ctx the context, which attributes the deletion to the acting user.
   * @param document the document to delete.
   */
  deleteDocument = async (ctx: Context, document: Document) => {
    const { transaction } = ctx;

    await this.removeDocumentInStructure(document, { transaction });

    // IDs come back breadth-first so reversing them destroys the deepest
    // descendants first.
    const childDocumentIds = (
      await document.findAllChildDocumentIds(undefined, { transaction })
    ).reverse();

    if (childDocumentIds.length) {
      const childDocuments = await Document.unsafeFindAll({
        transaction,
        where: {
          id: childDocumentIds,
        },
      });
      const childDocumentsById = keyBy(childDocuments, (child) => child.id);

      // Destroyed one at a time to ensure model hooks run for each document.
      for (const childDocumentId of childDocumentIds) {
        await childDocumentsById[childDocumentId]?.destroy(toHookContext(ctx));
      }
    }

    await document.destroy(toHookContext(ctx));
  };

  removeDocumentInStructure = async (
    document: Document,
    options?: FindOptions & {
      save?: boolean;
    }
  ) => {
    if (!this.documentStructure) {
      return;
    }

    let result: [NavigationNode, number] | undefined;

    const removeFromChildren = async (
      children: NavigationNode[],
      id: string
    ) => {
      children = await Promise.all(
        children.map(async (childDocument) => ({
          ...childDocument,
          children: await removeFromChildren(childDocument.children, id),
        }))
      );
      const match = find(children, {
        id,
      });

      if (match) {
        if (!result) {
          result = [
            match,
            findIndex(children, {
              id,
            }),
          ];
        }

        remove(children, {
          id,
        });
      }

      return children;
    };

    this.documentStructure = await removeFromChildren(
      this.documentStructure,
      document.id
    );

    // Sequelize doesn't seem to set the value with splice on JSONB field
    // https://github.com/sequelize/sequelize/blob/e1446837196c07b8ff0c23359b958d68af40fd6d/src/model.js#L3937
    this.changed("documentStructure", true);

    if (options?.save !== false) {
      await this.save({
        ...options,
        fields: ["documentStructure"],
      });
    }

    return result;
  };

  getDocumentParents = (documentId: string): string[] | void => {
    let result!: string[];

    const loopChildren = (documents: NavigationNode[], path: string[] = []) => {
      if (result) {
        return;
      }

      documents.forEach((document) => {
        if (document.id === documentId) {
          result = path;
        } else {
          loopChildren(document.children, [...path, document.id]);
        }
      });
    };

    if (this.documentStructure) {
      loopChildren(this.documentStructure);
    }

    return result;
  };

  /**
   * Update document's title and url in the documentStructure
   */
  updateDocument = async (
    updatedDocument: Document,
    options?: { transaction?: Transaction | null | undefined }
  ) => {
    if (!this.documentStructure) {
      return;
    }

    const { id } = updatedDocument;

    const updateChildren = (documents: NavigationNode[]): NavigationNode[] =>
      documents.map((document) => {
        if (document.id === id) {
          return updatedDocument.toShallowNavigationNode(document.children);
        }

        document.children = updateChildren(document.children);
        return document;
      });

    this.documentStructure = updateChildren(this.documentStructure);
    // Sequelize doesn't seem to set the value with splice on JSONB field
    // https://github.com/sequelize/sequelize/blob/e1446837196c07b8ff0c23359b958d68af40fd6d/src/model.js#L3937
    this.changed("documentStructure", true);
    await this.save({
      fields: ["documentStructure"],
      ...options,
    });

    return this;
  };

  addDocumentToStructure = async (
    document: Document,
    index?: number,
    options: FindOptions & {
      save?: boolean;
      silent?: boolean;
      documentJson?: NavigationNode;
      includeArchived?: boolean;
      insertOrder?: "prepend" | "append";
    } = {}
  ) => {
    if (!this.documentStructure) {
      this.documentStructure = [];
    }

    if (this.getDocumentTree(document.id)) {
      return this;
    }

    // If moving existing document with children, use existing structure
    const documentJson =
      options.documentJson ?? (await document.toNavigationNode(options));

    // Determine the insertion index based on order parameter or explicit index
    let insertionIndex: number;

    if (index !== undefined) {
      // Explicit index takes precedence
      insertionIndex = index;
    } else if (options.insertOrder === "prepend") {
      // Prepend to the beginning
      insertionIndex = 0;
    } else {
      // Default behavior: append to the end (maintains backward compatibility)
      insertionIndex = this.documentStructure.length;
    }

    if (!document.parentDocumentId) {
      // Note: Index is supported on DB level but it's being ignored
      // by the API presentation until we build product support for it.
      this.documentStructure.splice(insertionIndex, 0, documentJson);
    } else {
      // Recursively place document
      const placeDocument = (documentList: NavigationNode[]) =>
        documentList.map((childDocument) => {
          if (document.parentDocumentId === childDocument.id) {
            const childInsertionIndex =
              index !== undefined
                ? index
                : options.insertOrder === "prepend"
                  ? 0
                  : childDocument.children.length;
            childDocument.children.splice(childInsertionIndex, 0, documentJson);
          } else {
            childDocument.children = placeDocument(childDocument.children);
          }

          return childDocument;
        });

      this.documentStructure = placeDocument(this.documentStructure);
    }

    // Sequelize doesn't seem to set the value with splice on JSONB field
    // https://github.com/sequelize/sequelize/blob/e1446837196c07b8ff0c23359b958d68af40fd6d/src/model.js#L3937
    this.changed("documentStructure", true);

    if (options?.save !== false) {
      await this.save({
        ...options,
        fields: ["documentStructure"],
      });
    }

    return this;
  };

  /**
   * Get all of the document ids that are in this collection by
   * recursively iterating through `documentStructure`.
   *
   * @returns list of document ids
   */
  getAllDocumentIds = (): string[] => {
    if (!this.documentStructure) {
      return [];
    }

    const allDocumentIds: string[] = [];

    const loopChildren = (node: NavigationNode) => {
      if (node.type === NavigationNodeType.Link) {
        return;
      }
      allDocumentIds.push(node.id);
      (node.children ?? []).forEach((childNode) => {
        loopChildren(childNode);
      });
    };

    this.documentStructure.forEach(loopChildren);
    return allDocumentIds;
  };

  /**
   * Finds a link node in the documentStructure.
   *
   * @param linkId the id of the link node.
   * @returns the link node and the id of its parent document, or undefined if not found.
   */
  findLinkInStructure = (
    linkId: string
  ): { node: NavigationNode; parentDocumentId?: string } | undefined => {
    const result = findNavigationNode(this.documentStructure ?? [], linkId);
    return result && result.node.type === NavigationNodeType.Link
      ? { node: result.node, parentDocumentId: result.parentId }
      : undefined;
  };

  /**
   * Adds a link node to the documentStructure.
   *
   * @param node the link node to add.
   * @param parentDocumentId the id of the parent document, or undefined for the root.
   * @param index the position among the siblings, defaults to the end.
   * @param options options passed to save.
   * @returns the updated collection.
   * @throws ValidationError if the parent document is not found.
   */
  addLinkToStructure = (
    node: NavigationNode,
    parentDocumentId: string | undefined,
    index: number | undefined,
    options?: { transaction?: Transaction | null }
  ) =>
    this.saveStructure(
      insertNavigationNode(
        this.documentStructure ?? [],
        node,
        parentDocumentId,
        index
      ),
      options
    );

  /**
   * Updates the title and url of a link node in the documentStructure.
   *
   * @param linkId the id of the link node.
   * @param attributes the attributes to update.
   * @param options options passed to save.
   * @returns the updated collection.
   * @throws ValidationError if the link is not found.
   */
  updateLinkInStructure = (
    linkId: string,
    attributes: Partial<Pick<NavigationNode, "title" | "url">>,
    options?: { transaction?: Transaction | null }
  ) =>
    this.saveStructure(
      updateNavigationNode(this.documentStructure ?? [], linkId, (node) => ({
        ...node,
        title: attributes.title ?? node.title,
        url: attributes.url ?? node.url,
      })),
      options
    );

  /**
   * Moves a link node to a new position in the documentStructure.
   *
   * @param linkId the id of the link node.
   * @param parentDocumentId the id of the new parent document, or undefined for the root.
   * @param index the position among the new siblings, defaults to the end.
   * @param options options passed to save.
   * @returns the updated collection.
   * @throws ValidationError if the link or parent is not found.
   */
  moveLinkInStructure = (
    linkId: string,
    parentDocumentId: string | undefined,
    index: number | undefined,
    options?: { transaction?: Transaction | null }
  ) =>
    this.saveStructure(
      moveNavigationNode(
        this.documentStructure ?? [],
        linkId,
        parentDocumentId,
        index
      ),
      options
    );

  /**
   * Removes a link node from the documentStructure.
   *
   * @param linkId the id of the link node.
   * @param options options passed to save.
   * @returns the updated collection.
   * @throws ValidationError if the link is not found.
   */
  removeLinkFromStructure = (
    linkId: string,
    options?: { transaction?: Transaction | null }
  ) =>
    this.saveStructure(
      removeNavigationNode(this.documentStructure ?? [], linkId)?.nodes,
      options
    );

  /**
   * Returns a JSON representation of this collection suitable for use in the frontend navigation.
   *
   * @param children the document tree to include, from `structureFor`.
   * @returns NavigationNode
   */
  toNavigationNode = (
    children: NavigationNode[] = this.documentStructure ?? []
  ): NavigationNode => ({
    id: this.id,
    title: this.name,
    url: this.path,
    type: NavigationNodeType.Collection,
    icon: isNil(this.icon) ? undefined : this.icon,
    color: isNil(this.color) ? undefined : this.color,
    children: sortNavigationNodes(children, this.sort),
  });

  /**
   * Saves a changed documentStructure.
   *
   * @param structure the new structure, or undefined if the change failed.
   * @param options options passed to save.
   * @returns the updated collection.
   * @throws ValidationError if the structure is undefined.
   */
  private saveStructure = async (
    structure: NavigationNode[] | undefined,
    options?: { transaction?: Transaction | null }
  ) => {
    if (!structure) {
      throw ValidationError("Link or parent document not found");
    }

    this.documentStructure = structure;
    this.changed("documentStructure", true);
    return this.save({ ...options, fields: ["documentStructure"] });
  };

  /**
   * Lock the collection row and load its current owners, so that concurrent
   * owner changes are not lost.
   *
   * @param ctx the API context containing the transaction.
   * @returns the current owner IDs.
   */
  private async lockOwnerIds(ctx: Context): Promise<string[]> {
    const { transaction } = ctx;
    const locked = await Collection.unscoped().findOne({
      where: { id: this.id },
      attributes: ["id", "ownerIds"],
      transaction,
      lock: transaction?.LOCK.NO_KEY_UPDATE,
      paranoid: false,
      rejectOnEmpty: true,
    });
    const ownerIds = locked.ownerIds ?? [];

    // The change is compared with the locked owners, not the loaded owners.
    this.set("ownerIds", ownerIds, { raw: true });
    return ownerIds;
  }

  private static async findByIdentifier(
    id: Identifier,
    options: FindOptions<Collection> & AdditionalFindOptions,
    ctx?: Context
  ): Promise<Collection | null> {
    const where = this.lookupWhere(id, ctx, options.where);
    const {
      includeDocumentStructure,
      includeOwner,
      includeArchivedBy,
      userId,
      ...rest
    } = options;

    const scopes: (string | ScopeOptions)[] = [
      includeDocumentStructure ? "withDocumentStructure" : "defaultScope",
      {
        method: ["withMembership", userId],
      },
    ];

    if (includeOwner) {
      scopes.push("withUser");
    }
    if (includeArchivedBy) {
      scopes.push("withArchivedBy");
    }

    const scope = this.scope(scopes);

    const collection = where
      ? await scope.findOne({
          ...rest,
          where,
          rejectOnEmpty: false,
        })
      : null;

    if (!collection && rest.rejectOnEmpty) {
      throw rest.rejectOnEmpty instanceof Error
        ? rest.rejectOnEmpty
        : new EmptyResultError(
            `Collection doesn't exist with id: ${String(id)}`
          );
    }

    return collection;
  }
}

export default Collection;
