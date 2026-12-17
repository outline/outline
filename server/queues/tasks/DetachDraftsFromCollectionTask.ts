import { Op } from "sequelize";
import documentMover from "@server/commands/documentMover";
import { Collection, Document } from "@server/models";
import type { Context } from "@server/types";
import { runInTransaction } from "@server/storage/database";
import { BaseTask } from "./base/BaseTask";

type Props = {
  collectionId: string;
};

export default class DetachDraftsFromCollectionTask extends BaseTask<Props> {
  protected jobId({ collectionId }: Props) {
    return `detach-drafts:${collectionId}`;
  }

  async perform(ctx: Context, props: Props) {
    const collection = await Collection.findByPk(props.collectionId, {
      paranoid: false,
    });

    if (!collection || !(collection.deletedAt || collection.archivedAt)) {
      return;
    }

    const documents = await Document.unsafeFindAll({
      scope: "withDrafts",
      where: {
        collectionId: props.collectionId,
        publishedAt: {
          [Op.is]: null,
        },
      },
      paranoid: false,
    });

    return runInTransaction(ctx, async (ctx) => {
      for (const document of documents) {
        await documentMover(ctx, {
          document,
          collectionId: null,
        });
      }
    });
  }
}
