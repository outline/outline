import documentStateFlattener from "@server/commands/documentStateFlattener";
import { flattenDocumentStateQueue } from "..";
import { BaseTask } from "./base/BaseTask";

export interface FlattenDocumentStateTaskProps {
  /** The document ID to flatten. */
  documentId: string;
  /** The user that the notification to the collaboration server is from. */
  actorId: string;
  /** The event creation time used as the idle cutoff, when triggered by an update. */
  since?: string;
}

/**
 * Flattens the collaborative state of a document after its last collaboration
 * session closes. See documentStateFlattener. One job is queued per document,
 * it checks the conditions at the time it runs.
 */
export default class FlattenDocumentStateTask extends BaseTask<FlattenDocumentStateTaskProps> {
  public get options() {
    const options = super.options;
    delete options.backoff;
    return options;
  }

  public async perform({
    documentId,
    actorId,
    since,
  }: FlattenDocumentStateTaskProps) {
    await documentStateFlattener({
      documentId,
      actorId,
      since: since ? new Date(since) : new Date(),
    });
  }

  protected jobId({ documentId, since }: FlattenDocumentStateTaskProps) {
    return since
      ? `flatten-document-state:debounced:${documentId}:${Date.parse(since)}`
      : `flatten-document-state:${documentId}`;
  }

  protected queue() {
    return flattenDocumentStateQueue();
  }
}
