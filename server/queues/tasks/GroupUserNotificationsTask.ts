import { NotificationEventType } from "@shared/types";
import { Group, Notification, User } from "@server/models";
import { runInTransaction } from "@server/storage/database";
import type { Context, GroupUserEvent } from "@server/types";
import { BaseTask, TaskPriority } from "./base/BaseTask";

/**
 * Notifies a user when another user adds them to or removes them from a group
 * that is not managed by an external provider.
 */
export default class GroupUserNotificationsTask extends BaseTask<GroupUserEvent> {
  public async perform(ctx: Context, event: GroupUserEvent) {
    const notificationEvent =
      GroupUserNotificationsTask.notificationEvents[event.name];
    if (!notificationEvent) {
      return;
    }

    await this.deleteUnreadNotifications(ctx, event);

    // Additions and removals share a single preference.
    const recipient = await User.findByPk(event.userId);
    if (
      !recipient ||
      recipient.isSuspended ||
      !recipient.subscribedToEventType(NotificationEventType.AddUserToGroup)
    ) {
      return;
    }

    // Memberships of externally managed groups only change through sync.
    const group = await Group.findByPk(event.modelId);
    if (!group || group.externalId) {
      return;
    }

    await Notification.create({
      event: notificationEvent,
      userId: event.userId,
      actorId: event.actorId,
      teamId: event.teamId,
      groupId: group.id,
    });
  }

  public get options() {
    return {
      priority: TaskPriority.Background,
    };
  }

  /** The notification type for each group membership event. */
  private static notificationEvents: Record<
    GroupUserEvent["name"],
    NotificationEventType
  > = {
    "groups.add_user": NotificationEventType.AddUserToGroup,
    "groups.remove_user": NotificationEventType.RemoveUserFromGroup,
  };

  /**
   * Deletes the user's unread membership notifications for the group, so that
   * only the latest change is shown.
   *
   * @param ctx The API context of the actor.
   * @param event The group membership event.
   */
  private async deleteUnreadNotifications(ctx: Context, event: GroupUserEvent) {
    await runInTransaction(ctx, (ctx) =>
      Notification.destroyWithCtx(ctx, {
        where: {
          event: Object.values(GroupUserNotificationsTask.notificationEvents),
          userId: event.userId,
          groupId: event.modelId,
          viewedAt: null,
        },
      })
    );
  }
}
