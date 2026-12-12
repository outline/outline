import { CollectionPermission, NotificationEventType } from "@shared/types";
import type { User } from "@server/models";
import { GroupMembership, Notification, UserMembership } from "@server/models";
import {
  buildCollection,
  buildGroup,
  buildGroupUser,
  buildGuestUser,
  buildUser,
} from "@server/test/factories";
import CollectionAddUserNotificationsTask from "./CollectionAddUserNotificationsTask";

const ip = "127.0.0.1";

describe("CollectionAddUserNotificationsTask", () => {
  const perform = async (ownerIds: (userId: string) => string[]) => {
    const actor = await buildUser();
    const user = await buildUser({ teamId: actor.teamId });
    const collection = await buildCollection({
      teamId: actor.teamId,
      userId: actor.id,
      ownerIds: ownerIds(user.id),
    });
    const membership = await UserMembership.create({
      collectionId: collection.id,
      userId: user.id,
      createdById: actor.id,
      permission: CollectionPermission.Admin,
    });

    await new CollectionAddUserNotificationsTask().perform({
      name: "collections.add_user",
      userId: user.id,
      modelId: membership.id,
      collectionId: collection.id,
      teamId: actor.teamId,
      actorId: actor.id,
      ip,
    });

    return Notification.count({
      where: {
        userId: user.id,
        event: NotificationEventType.AddUserToCollection,
      },
    });
  };

  it("should notify a user added to a collection", async () => {
    expect(await perform(() => [])).toBe(1);
  });

  it("should not notify a user that is an owner of the collection", async () => {
    expect(await perform((userId) => [userId])).toBe(0);
  });

  describe("existing access", () => {
    const addGroup = async ({
      recipient,
      collectionPermission,
      existing,
      added,
    }: {
      recipient?: (teamId: string) => Promise<User>;
      collectionPermission: CollectionPermission | null;
      existing?: CollectionPermission;
      added: CollectionPermission;
    }) => {
      const actor = await buildUser();
      const user = recipient
        ? await recipient(actor.teamId)
        : await buildUser({ teamId: actor.teamId });
      const collection = await buildCollection({
        teamId: actor.teamId,
        userId: actor.id,
        permission: collectionPermission,
      });
      if (existing) {
        await UserMembership.create({
          collectionId: collection.id,
          userId: user.id,
          createdById: actor.id,
          permission: existing,
        });
      }
      const group = await buildGroup({ teamId: actor.teamId });
      await buildGroupUser({ groupId: group.id, userId: user.id });
      const membership = await GroupMembership.create({
        collectionId: collection.id,
        groupId: group.id,
        createdById: actor.id,
        permission: added,
      });

      await new CollectionAddUserNotificationsTask().perform({
        name: "collections.add_user",
        userId: user.id,
        modelId: membership.id,
        collectionId: collection.id,
        teamId: actor.teamId,
        actorId: actor.id,
        changes: { attributes: { permission: added }, previous: {} },
        ip,
      });

      return Notification.count({
        where: {
          userId: user.id,
          collectionId: collection.id,
          event: NotificationEventType.AddUserToCollection,
        },
      });
    };

    it("should notify a group member without other access", async () => {
      expect(
        await addGroup({
          collectionPermission: null,
          added: CollectionPermission.Read,
        })
      ).toBe(1);
    });

    it("should not notify a group member with the same direct access", async () => {
      expect(
        await addGroup({
          collectionPermission: null,
          existing: CollectionPermission.Read,
          added: CollectionPermission.Read,
        })
      ).toBe(0);
    });

    it("should notify a group member whose access goes up", async () => {
      expect(
        await addGroup({
          collectionPermission: null,
          existing: CollectionPermission.Read,
          added: CollectionPermission.ReadWrite,
        })
      ).toBe(1);
    });

    it("should not notify a member of a workspace-wide collection", async () => {
      expect(
        await addGroup({
          collectionPermission: CollectionPermission.ReadWrite,
          added: CollectionPermission.Read,
        })
      ).toBe(0);
    });

    it("should notify a guest of a workspace-wide collection", async () => {
      expect(
        await addGroup({
          recipient: (teamId) => buildGuestUser({ teamId }),
          collectionPermission: CollectionPermission.ReadWrite,
          added: CollectionPermission.Read,
        })
      ).toBe(1);
    });
  });
});
