import type { CollectionPermission } from "@shared/types";
import { NotificationEventType } from "@shared/types";
import { Collection, Notification, User } from "@server/models";
import type { CollectionUserEvent } from "@server/types";
import { isElevatedCollectionPermission } from "@server/utils/permissions";
import { BaseTask, TaskPriority } from "./base/BaseTask";

export default class CollectionAddUserNotificationsTask extends BaseTask<CollectionUserEvent> {
  public async perform(event: CollectionUserEvent) {
    const recipient = await User.findByPk(event.userId);
    if (
      !recipient ||
      recipient.isSuspended ||
      !recipient.subscribedToEventType(
        NotificationEventType.AddUserToCollection
      )
    ) {
      return;
    }

    // Owners receive a notification for being made an owner instead.
    if (
      recipient.subscribedToEventType(
        NotificationEventType.AddOwnerToCollection
      )
    ) {
      const collection = await Collection.unscoped().findByPk(
        event.collectionId,
        { attributes: ["id", "ownerIds"] }
      );
      if (collection?.ownerIds?.includes(recipient.id)) {
        return;
      }
    }

    // Skip people whose access does not go up, such as group members that
    // already have access to the collection.
    const permission = event.changes?.attributes.permission as
      | CollectionPermission
      | undefined;
    if (
      permission &&
      !(await isElevatedCollectionPermission({
        user: recipient,
        collectionId: event.collectionId,
        permission,
        skipMembershipId: event.modelId,
      }))
    ) {
      return;
    }

    await Notification.create({
      event: NotificationEventType.AddUserToCollection,
      userId: event.userId,
      actorId: event.actorId,
      teamId: event.teamId,
      collectionId: event.collectionId,
      membershipId: event.modelId,
    });
  }

  public get options() {
    return {
      priority: TaskPriority.Background,
    };
  }
}
