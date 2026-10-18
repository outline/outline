import * as Y from "yjs";
import type { ProsemirrorData } from "@shared/types";
import { ProposalPatchStatus } from "@shared/types";
import { serializer } from "@server/editor";
import { ValidationError } from "@server/errors";
import type { Proposal } from "@server/models";
import { Document, Event, ProposalPatch } from "@server/models";
import { ProposalHelper } from "@server/models/helpers/ProposalHelper";
import type { APIContext } from "@server/types";

type Props = {
  /** The proposal to accept. */
  proposal: Proposal;
  /** Accept only these patches, defaults to every pending patch. */
  patchIds?: string[];
};

/**
 * This command applies a proposal's pending patches to the live document. The
 * patches' Yjs updates are integrated into the document state — CRDT merge
 * semantics reconcile any edits made since the patches were authored — and the
 * change is broadcast to connected editors through the collaboration server.
 *
 * @param ctx The API context, must carry a transaction
 * @param props The proposal to accept
 * @returns the accepted patches.
 * @throws ValidationError when the proposal has no pending patches to accept.
 */
export default async function documentProposalAcceptor(
  ctx: APIContext,
  { proposal, patchIds }: Props
): Promise<ProposalPatch[]> {
  const { user } = ctx.state.auth;
  const { transaction } = ctx.state;

  // Take the document row lock so accepts serialize against collaborative
  // saves and concurrent proposal submits, mirroring documentUpdater.
  const document = await Document.unscoped().findOne({
    where: { id: proposal.documentId },
    transaction,
    lock: {
      of: Document,
      level: transaction.LOCK.UPDATE,
    },
    rejectOnEmpty: true,
  });

  const pending = await ProposalPatch.findAll({
    where: {
      proposalId: proposal.id,
      status: ProposalPatchStatus.Pending,
    },
    order: [["sequence", "ASC"]],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  const accepted = patchIds
    ? pending.filter((patch) => patchIds.includes(patch.id))
    : pending;

  if (accepted.length === 0) {
    throw ValidationError("No pending patches to accept");
  }
  if (!document.state) {
    throw ValidationError("Document has no collaborative state");
  }

  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, document.state);
  for (const patch of accepted) {
    Y.applyUpdate(ydoc, patch.updateData);
  }

  const node = ProposalHelper.toNode(ydoc);
  // Round-trip through JSON so the stored content is canonical, matching
  // documentCollaborativeUpdater.
  const content = JSON.parse(JSON.stringify(node.toJSON())) as ProsemirrorData;

  document.state = Buffer.from(Y.encodeStateAsUpdate(ydoc));
  document.changed("state", true);
  document.content = content;
  document.text = serializer.serialize(node);
  document.lastModifiedById = proposal.authorId;
  await document.saveWithCtx(ctx);

  for (const patch of accepted) {
    patch.resolve(ProposalPatchStatus.Accepted, user);
    await patch.save({ transaction });
  }

  const remaining = pending.filter(
    (patch) => patch.status === ProposalPatchStatus.Pending
  );
  if (remaining.length === 0) {
    await proposal.destroy({ transaction });
  }

  await Event.createFromContext(
    ctx,
    {
      name: "proposals.accept",
      modelId: proposal.id,
      documentId: document.id,
      collectionId: document.collectionId,
    },
    {},
    { transaction }
  );

  return accepted;
}
