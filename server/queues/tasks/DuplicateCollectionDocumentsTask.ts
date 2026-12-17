import { Op } from "sequelize";
import { documentsDuplicator } from "@server/commands/documentDuplicator";
import { Collection, Document } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import type { Context } from "@server/types";
import { runInTransaction } from "@server/storage/database";
import { BaseTask } from "./base/BaseTask";

type Props = {
  /** The collection to duplicate documents into */
  collectionId: string;
  /** The collection to duplicate documents from */
  originalCollectionId: string;
};

export default class DuplicateCollectionDocumentsTask extends BaseTask<Props> {
  protected jobId({ collectionId }: Props) {
    return `duplicate-collection:${collectionId}`;
  }

  async perform(ctx: Context, props: Props) {
    const [collection, original] = await Promise.all([
      Collection.findByPk(props.collectionId),
      Collection.findByPk(props.originalCollectionId),
    ]);

    if (!original || !collection?.isActive) {
      return;
    }

    const rootDocuments = await Document.findAllWithCtx(ctx, {
      includeViews: false,
      where: {
        collectionId: original.id,
        parentDocumentId: {
          [Op.is]: null,
        },
        archivedAt: {
          [Op.is]: null,
        },
      },
    });

    if (!rootDocuments.length) {
      return;
    }

    const structure = await original.structureFor(ctx.auth.user);
    const sorted = DocumentHelper.sortDocumentsByStructure(
      rootDocuments,
      structure
    ).reverse(); // we have to reverse since the root documents will be added in reverse order

    return runInTransaction(ctx, async (ctx) => {
      // The whole collection is duplicated as one unit so that links between
      // documents in different trees are remapped to the copies.
      await documentsDuplicator(ctx, {
        documents: sorted,
        collection,
        recursive: true,
      });
    });
  }
}
