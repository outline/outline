import { Node } from "prosemirror-model";
import { yDocToProsemirrorJSON } from "y-prosemirror";
import * as Y from "yjs";
import { schema } from "@server/editor";
import type ProposalPatch from "@server/models/ProposalPatch";

export class ProposalHelper {
  /**
   * Rebuilds a proposal's fork view by cloning the live document state and
   * applying the given patches in sequence order.
   *
   * @param state - the live document's encoded Yjs state.
   * @param patches - the patches to apply, they will be sorted by sequence.
   * @param clientID - optional clientID to assign to the fork, so that further
   *   edits made to the returned document are attributed to it.
   * @returns a Y.Doc representing the proposed future revision.
   */
  public static rehydrateFork(
    state: Uint8Array,
    patches: ProposalPatch[],
    clientID?: number
  ): Y.Doc {
    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, state);

    const ordered = [...patches].sort((a, b) => a.sequence - b.sequence);
    for (const patch of ordered) {
      Y.applyUpdate(ydoc, patch.updateData);
    }

    if (clientID !== undefined) {
      ydoc.clientID = clientID;
    }
    return ydoc;
  }

  /**
   * Converts a Y.Doc to a ProseMirror document node.
   *
   * @param ydoc - the Y.Doc to convert.
   * @returns the ProseMirror document node.
   */
  public static toNode(ydoc: Y.Doc): Node {
    return Node.fromJSON(schema, yDocToProsemirrorJSON(ydoc, "default"));
  }
}
