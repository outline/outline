import documentStateFlattener from "@server/commands/documentStateFlattener";
import { BaseTask } from "./base/BaseTask";
import type { Context } from "@server/types";

interface Props {
  /** The document ID to flatten. */
  documentId: string;
  /** The user that the notification to the collaboration server is from. */
  actorId: string;
}

/**
 * Flattens the collaborative state of a document after its last collaboration
 * session closes. See documentStateFlattener. One job is queued per document,
 * it checks the conditions at the time it runs.
 */
export default class FlattenDocumentStateTask extends BaseTask<Props> {
  public async perform(_ctx: Context, { documentId, actorId }: Props) {
    await documentStateFlattener({ documentId, actorId, since: new Date() });
  }

  protected jobId({ documentId }: Props) {
    return `flatten-document-state:${documentId}`;
  }
}
