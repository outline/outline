import { Op } from "sequelize";
import { GroupUser } from "@server/models";
import type { CollectionGroupEvent, CollectionUserEvent } from "@server/types";
import { BaseTask, TaskPriority } from "./base/BaseTask";
import CollectionAddUserNotificationsTask from "./CollectionAddUserNotificationsTask";

export default class CollectionAddGroupNotificationsTask extends BaseTask<CollectionGroupEvent> {
  public async perform(event: CollectionGroupEvent) {
    await GroupUser.findAllInBatches<GroupUser>(
      {
        where: {
          groupId: event.modelId,
          userId: {
            [Op.ne]: event.actorId,
          },
        },
        batchLimit: 10,
      },
      async (groupUsers) => {
        await Promise.all(
          groupUsers.map(async (groupUser) => {
            await new CollectionAddUserNotificationsTask().schedule({
              ...event,
              name: "collections.add_user",
              modelId: event.data.membershipId,
              userId: groupUser.userId,
            } as CollectionUserEvent);
          })
        );
      }
    );
  }

  public get options() {
    return {
      priority: TaskPriority.Background,
    };
  }
}
