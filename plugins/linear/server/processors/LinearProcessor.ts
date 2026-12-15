import { IntegrationService } from "@shared/types";
import { Integration } from "@server/models";
import BaseProcessor from "@server/queues/processors/BaseProcessor";
import type { DocumentEvent, Event, RevisionEvent } from "@server/types";
import { Linear } from "../linear";
import LinearBacklinksTask from "../tasks/LinearBacklinksTask";

export default class LinearProcessor extends BaseProcessor {
  static applicableEvents: Event["name"][] = [
    "documents.publish",
    "documents.unpublish",
    "documents.delete",
    "documents.restore",
    "revisions.create",
  ];

  async perform(event: DocumentEvent | RevisionEvent) {
    const integrations = await Integration.scope("withAuthentication").findAll({
      where: { teamId: event.teamId, service: IntegrationService.Linear },
    });

    // Integrations installed before the write scope was requested must be reconnected.
    if (!integrations.some(Linear.canWrite)) {
      return;
    }

    await new LinearBacklinksTask().schedule({
      documentId: event.documentId,
      revisionId: event.name === "revisions.create" ? event.modelId : undefined,
    });
  }
}
