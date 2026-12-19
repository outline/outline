import { Op, Sequelize } from "sequelize";
import type { WhereOptions } from "sequelize";
import { IntegrationService } from "@shared/types";
import { Document, Integration } from "@server/models";
import BaseProcessor from "@server/queues/processors/BaseProcessor";
import type {
  CollectionEvent,
  DocumentEvent,
  Event,
  RevisionEvent,
} from "@server/types";
import { Linear } from "../linear";
import LinearBacklinksTask from "../tasks/LinearBacklinksTask";

export default class LinearProcessor extends BaseProcessor {
  static applicableEvents: Event["name"][] = [
    "documents.publish",
    "documents.unpublish",
    "documents.delete",
    "documents.restore",
    "revisions.create",
    "collections.delete",
  ];

  async perform(event: DocumentEvent | RevisionEvent | CollectionEvent) {
    const integrations = await Integration.scope("withAuthentication").findAll({
      where: { teamId: event.teamId, service: IntegrationService.Linear },
    });

    // Integrations installed before the write scope was requested must be reconnected.
    if (!integrations.some(Linear.canWrite)) {
      return;
    }

    // Deleting a collection deletes its documents without an event for each.
    if (!("documentId" in event)) {
      await this.scheduleMentioning({ collectionId: event.collectionId });
      return;
    }

    await new LinearBacklinksTask().schedule({
      documentId: event.documentId,
      revisionId: event.name === "revisions.create" ? event.modelId : undefined,
    });

    // Deleting a document deletes its children without an event for each.
    if (event.name === "documents.delete") {
      const document = await Document.findByPk(event.documentId, {
        paranoid: false,
      });
      const childIds = await document?.findAllChildDocumentIds(undefined, {
        paranoid: false,
      });
      if (childIds?.length) {
        await this.scheduleMentioning({ id: childIds });
      }
    }
  }

  /**
   * Schedules a sync for each matching document whose content mentions Linear.
   *
   * @param where the documents to check, including deleted ones.
   */
  private async scheduleMentioning(where: WhereOptions<Document>) {
    const documents = await Document.unsafeFindAll({
      scope: null,
      attributes: ["id"],
      paranoid: false,
      where: {
        ...where,
        [Op.and]: [
          Sequelize.where(Sequelize.cast(Sequelize.col("content"), "text"), {
            [Op.like]: "%linear.app%",
          }),
        ],
      },
    });

    await Promise.all(
      documents.map((document) =>
        new LinearBacklinksTask().schedule({ documentId: document.id })
      )
    );
  }
}
