import { Op } from "sequelize";
import { NotificationEventType } from "@shared/types";
import { Notification } from "@server/models";
import type { Context, CommentReactionEvent } from "@server/types";
import { runInTransaction } from "@server/storage/database";
import { BaseTask, TaskPriority } from "./base/BaseTask";

export default class ReactionRemovedNotificationsTask extends BaseTask<CommentReactionEvent> {
  public async perform(ctx: Context, event: CommentReactionEvent) {
    const { emoji } = event.data;

    if (event.name !== "comments.remove_reaction") {
      return;
    }

    await runInTransaction(ctx, async (ctx, transaction) => {
      const notifications = await Notification.findAll({
        lock: {
          level: transaction.LOCK.UPDATE,
          of: Notification,
        },
        where: {
          actorId: event.actorId,
          commentId: event.modelId,
          viewedAt: {
            [Op.eq]: null, // Only target notifications that haven't been viewed
          },
          event: NotificationEventType.ReactionsCreate,
          data: {
            emoji,
          },
        },
      });

      await Promise.all(
        notifications.map(async (notification) =>
          notification.updateWithCtx(ctx, { archivedAt: new Date() })
        )
      );
    });
  }

  public get options() {
    return {
      priority: TaskPriority.Background,
    };
  }
}
