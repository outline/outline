import { Transaction } from "sequelize";
import { SubscriptionType } from "@shared/types";
import Logger from "@server/logging/Logger";
import { Document, Subscription, User } from "@server/models";
import { can } from "@server/policies";
import type { Context, DocumentUserEvent } from "@server/types";
import { runInTransaction } from "@server/storage/database";
import { BaseTask } from "./base/BaseTask";

export default class DocumentSubscriptionRemoveUserTask extends BaseTask<DocumentUserEvent> {
  public async perform(ctx: Context, event: DocumentUserEvent) {
    const user = await User.findByPk(event.userId);

    if (!user) {
      return;
    }

    const document = await Document.findByPk(event.documentId, {
      userId: user.id,
    });

    if (can(user, "read", document)) {
      Logger.debug(
        "task",
        `Skip unsubscribing user ${user.id} as they have permission to the document ${event.documentId} through other means`
      );
      return;
    }

    await runInTransaction(ctx, async (ctx, transaction) => {
      const subscription = await Subscription.findOne({
        where: {
          userId: user.id,
          documentId: event.documentId,
          event: SubscriptionType.Document,
        },
        transaction,
        lock: Transaction.LOCK.UPDATE,
      });

      await subscription?.destroyWithCtx(ctx);
    });
  }
}
