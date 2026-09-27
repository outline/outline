import teamUpdater from "@server/commands/teamUpdater";
import { Team } from "@server/models";
import { runInTransaction } from "@server/storage/database";
import type { Context, Event as TEvent, CollectionEvent } from "@server/types";
import DetachDraftsFromCollectionTask from "../tasks/DetachDraftsFromCollectionTask";
import BaseProcessor from "./BaseProcessor";

export default class CollectionsProcessor extends BaseProcessor {
  static applicableEvents: TEvent["name"][] = [
    "collections.delete",
    "collections.archive",
  ];

  async perform(ctx: Context, event: CollectionEvent) {
    await new DetachDraftsFromCollectionTask().schedule(ctx, {
      collectionId: event.collectionId,
    });

    await runInTransaction(ctx, async (ctx, transaction) => {
      const team = await Team.findByPk(event.teamId, {
        transaction,
        lock: transaction.LOCK.NO_KEY_UPDATE,
      });

      if (team?.defaultCollectionId === event.collectionId) {
        await teamUpdater(ctx, {
          params: { defaultCollectionId: null },
          user: ctx.auth.user,
          team,
        });
      }
    });
  }
}
