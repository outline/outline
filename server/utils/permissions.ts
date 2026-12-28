import { compact, orderBy } from "es-toolkit/compat";
import type { WhereOptions } from "sequelize";
import { Op } from "sequelize";
import { CollectionPermission, DocumentPermission } from "@shared/types";
import type { User } from "@server/models";
import {
  Collection,
  Document,
  Group,
  GroupMembership,
  UserMembership,
} from "@server/models";
import { authorize } from "@server/policies";

/** Priority of collection permissions — a higher value takes precedence. */
export const CollectionPermissionPriority = {
  [CollectionPermission.Admin]: 2,
  [CollectionPermission.ReadWrite]: 1,
  [CollectionPermission.Read]: 0,
} satisfies Record<CollectionPermission, number>;

/** Priority of document permissions — a higher value takes precedence. */
export const DocumentPermissionPriority = {
  [DocumentPermission.Admin]: 2,
  [DocumentPermission.ReadWrite]: 1,
  [DocumentPermission.Read]: 0,
} satisfies Record<DocumentPermission, number>;

/**
 * Check if the given user can access a document
 *
 * @param user - The user to check
 * @param documentId - The document to check
 * @returns Boolean whether the user can access the document
 */
export const canUserAccessDocument = async (user: User, documentId: string) => {
  try {
    const document = await Document.findByPk(documentId, {
      userId: user.id,
    });
    authorize(user, "read", document);
    return true;
  } catch (_err) {
    return false;
  }
};

/**
 * Determines whether the user's access to a document is being elevated with the new permission.
 *
 * @param {Object} params Input parameters.
 * @param {string} params.userId The user to check.
 * @param {string} params.documentId The document to check.
 * @param {DocumentPermission} params.permission The new permission given to the user.
 * @param {string} params.skipMembershipId The membership to skip when comparing the existing permissions.
 * @returns {boolean} Whether the user has a higher access level
 */
export const isElevatedPermission = async ({
  userId,
  documentId,
  permission,
  skipMembershipId,
}: {
  userId: string;
  documentId: string;
  permission: DocumentPermission;
  skipMembershipId?: string;
}) => {
  const existingPermission = await getDocumentPermission({
    userId,
    documentId,
    skipMembershipId,
  });

  if (!existingPermission) {
    return true;
  }

  return (
    DocumentPermissionPriority[existingPermission] <
    DocumentPermissionPriority[permission]
  );
};

/**
 * Returns the user's permission to a document.
 *
 * @param {Object} params Input parameters.
 * @param {string} params.userId The user to check.
 * @param {string} params.documentId The document to check.
 * @param {string} params.skipMembershipId The membership to skip when comparing the existing permissions.
 * @returns {DocumentPermission | undefined} Highest permission, if it exists.
 */
export const getDocumentPermission = async ({
  userId,
  documentId,
  skipMembershipId,
}: {
  userId: string;
  documentId: string;
  skipMembershipId?: string;
}): Promise<DocumentPermission | undefined> => {
  const document = await Document.findByPk(documentId, { userId });
  const permissions: DocumentPermission[] = [];

  const collection = document?.collection;
  if (collection) {
    const collectionPermissions = orderBy(
      compact([
        collection.permission,
        ...compact(
          collection.memberships?.map(
            (m) => m.permission as CollectionPermission
          )
        ),
        ...compact(
          collection.groupMemberships?.map(
            (m) => m.permission as CollectionPermission
          )
        ),
      ]),
      (permission) => CollectionPermissionPriority[permission],
      "desc"
    );

    if (collectionPermissions[0]) {
      permissions.push(
        collectionPermissions[0] === CollectionPermission.Read
          ? DocumentPermission.Read
          : DocumentPermission.ReadWrite
      );
    }
  }

  const userMembershipWhere: WhereOptions<UserMembership> = {
    userId,
    documentId,
  };
  const groupMembershipWhere: WhereOptions<GroupMembership> = {
    documentId,
  };

  if (skipMembershipId) {
    userMembershipWhere.id = { [Op.ne]: skipMembershipId };
    groupMembershipWhere.id = { [Op.ne]: skipMembershipId };
  }

  const [userMemberships, groupMemberships] = await Promise.all([
    UserMembership.findAll({
      where: userMembershipWhere,
    }),
    GroupMembership.findAll({
      where: groupMembershipWhere,
      include: [
        {
          model: Group.filterByMember(userId),
          as: "group",
          required: true,
        },
      ],
    }),
  ]);

  permissions.push(
    ...userMemberships.map((m) => m.permission as DocumentPermission),
    ...groupMemberships.map((m) => m.permission as DocumentPermission)
  );

  const orderedPermissions = orderBy(
    permissions,
    (permission) => DocumentPermissionPriority[permission],
    "desc"
  );

  return orderedPermissions[0];
};

/**
 * Returns the user's highest permission to a collection, from its workspace-wide
 * permission and from their user and group memberships.
 *
 * @param params Input parameters.
 * @param params.user The user to check.
 * @param params.collectionId The collection to check.
 * @param params.skipMembershipId The membership to skip, such as the one being added.
 * @returns The highest permission, if the user has any.
 */
export const getCollectionPermission = async ({
  user,
  collectionId,
  skipMembershipId,
}: {
  user: User;
  collectionId: string;
  skipMembershipId?: string;
}): Promise<CollectionPermission | undefined> => {
  const skip = skipMembershipId ? { id: { [Op.ne]: skipMembershipId } } : {};

  const [collection, userMemberships, groupMemberships] = await Promise.all([
    Collection.unscoped().findByPk(collectionId, {
      attributes: ["id", "permission"],
    }),
    UserMembership.findAll({
      attributes: ["id", "permission"],
      where: { userId: user.id, collectionId, ...skip },
    }),
    GroupMembership.findAll({
      attributes: ["id", "permission"],
      where: { collectionId, ...skip },
      include: [
        {
          model: Group.filterByMember(user.id),
          as: "group",
          required: true,
          attributes: ["id"],
        },
      ],
    }),
  ]);

  const permissions = compact([
    // Guests do not get the workspace-wide permission.
    user.isGuest ? null : collection?.permission,
    ...userMemberships.map((m) => m.permission as CollectionPermission),
    ...groupMemberships.map((m) => m.permission as CollectionPermission),
  ]);

  return orderBy(
    permissions,
    (permission) => CollectionPermissionPriority[permission],
    "desc"
  )[0];
};

/**
 * Determines whether the user's access to a collection goes up with the new
 * permission.
 *
 * @param params Input parameters.
 * @param params.user The user to check.
 * @param params.collectionId The collection to check.
 * @param params.permission The new permission given to the user.
 * @param params.skipMembershipId The membership that gives the new permission.
 * @returns Whether the new permission is higher than the user's existing access.
 */
export const isElevatedCollectionPermission = async ({
  user,
  collectionId,
  permission,
  skipMembershipId,
}: {
  user: User;
  collectionId: string;
  permission: CollectionPermission;
  skipMembershipId?: string;
}) => {
  const existing = await getCollectionPermission({
    user,
    collectionId,
    skipMembershipId,
  });

  if (!existing) {
    return true;
  }

  return (
    CollectionPermissionPriority[existing] <
    CollectionPermissionPriority[permission]
  );
};
