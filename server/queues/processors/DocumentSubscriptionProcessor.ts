import { GroupUser } from "@server/models";
import type {
  Context,
  CollectionGroupEvent,
  CollectionOwnerEvent,
  CollectionUserEvent,
  DocumentGroupEvent,
  DocumentOwnerEvent,
  DocumentUserEvent,
  Event,
} from "@server/types";
import CollectionSubscriptionAddOwnerTask from "../tasks/CollectionSubscriptionAddOwnerTask";
import CollectionSubscriptionRemoveUserTask from "../tasks/CollectionSubscriptionRemoveUserTask";
import DocumentSubscriptionAddOwnerTask from "../tasks/DocumentSubscriptionAddOwnerTask";
import DocumentSubscriptionRemoveUserTask from "../tasks/DocumentSubscriptionRemoveUserTask";
import BaseProcessor from "./BaseProcessor";

type ReceivedEvent =
  | CollectionUserEvent
  | CollectionGroupEvent
  | DocumentUserEvent
  | DocumentGroupEvent
  | DocumentOwnerEvent
  | CollectionOwnerEvent;

export default class DocumentSubscriptionProcessor extends BaseProcessor {
  static applicableEvents: Event["name"][] = [
    "collections.remove_user",
    "collections.remove_group",
    "documents.remove_user",
    "documents.remove_group",
    "documents.add_owner",
    "collections.add_owner",
  ];

  async perform(ctx: Context, event: ReceivedEvent) {
    switch (event.name) {
      case "collections.remove_user": {
        await new CollectionSubscriptionRemoveUserTask().schedule(ctx, event);
        return;
      }

      case "collections.remove_group":
        return this.handleRemoveGroupFromCollection(ctx, event);

      case "documents.remove_user": {
        await new DocumentSubscriptionRemoveUserTask().schedule(ctx, event);
        return;
      }

      case "documents.remove_group":
        return this.handleRemoveGroupFromDocument(ctx, event);

      case "documents.add_owner": {
        await new DocumentSubscriptionAddOwnerTask().schedule(ctx, event);
        return;
      }

      case "collections.add_owner": {
        await new CollectionSubscriptionAddOwnerTask().schedule(ctx, event);
        return;
      }

      default:
    }
  }

  private async handleRemoveGroupFromCollection(
    ctx: Context,
    event: CollectionGroupEvent
  ) {
    await GroupUser.findAllInBatches<GroupUser>(
      {
        where: {
          groupId: event.modelId,
        },
        batchLimit: 10,
      },
      async (groupUsers) => {
        await Promise.all(
          groupUsers.map((groupUser) =>
            new CollectionSubscriptionRemoveUserTask().schedule(ctx, {
              ...event,
              name: "collections.remove_user",
              userId: groupUser.userId,
            } as CollectionUserEvent)
          )
        );
      }
    );
  }

  private async handleRemoveGroupFromDocument(
    ctx: Context,
    event: DocumentGroupEvent
  ) {
    await GroupUser.findAllInBatches<GroupUser>(
      {
        where: {
          groupId: event.modelId,
        },
        batchLimit: 10,
      },
      async (groupUsers) => {
        await Promise.all(
          groupUsers.map((groupUser) =>
            new DocumentSubscriptionRemoveUserTask().schedule(ctx, {
              ...event,
              name: "documents.remove_user",
              userId: groupUser.userId,
            } as DocumentUserEvent)
          )
        );
      }
    );
  }
}
