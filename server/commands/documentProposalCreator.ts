import { v4 as uuidv4 } from "uuid";
import { updateYFragment } from "y-prosemirror";
import * as Y from "yjs";
import { withTrailingNode } from "@shared/editor/lib/trailingNode";
import { ProposalPatchStatus, type TextEditMode } from "@shared/types";
import { ValidationError } from "@server/errors";
import { Document, Proposal, ProposalPatch } from "@server/models";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { ProposalHelper } from "@server/models/helpers/ProposalHelper";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import { authorize } from "@server/policies";
import type { Context } from "@server/types";

type Props = {
  /** The document the proposal targets. */
  document: Document;
  /** An existing proposal to attach the patch to. */
  proposalId?: string;
  /** Caller-supplied run identifier used to group edits when no proposalId is given. */
  sessionId: string;
  /** Reviewer-facing label, required when the proposal is created. */
  title?: string;
  /** Optional explanation of why the change is proposed. */
  rationale?: string;
  /** The markdown text to apply. */
  text: string;
  /** The edit mode to use when applying the text. */
  editMode?: TextEditMode;
  /** The markdown text to find when using "patch" edit mode. */
  findText?: string;
  /** The version of the client editor that was used. */
  editorVersion?: string;
};

/**
 * This command records a proposed edit to a document as a pending proposal
 * patch instead of applying it directly. The edit is translated into a Yjs
 * update buffer against the proposal's fork view — the live document plus any
 * previously submitted pending patches.
 *
 * @param ctx The API context, must carry a transaction
 * @param props The properties of the proposal patch to create
 * @returns the proposal and the newly created patch.
 * @throws ValidationError when the edit cannot be computed or is a no-op.
 */
export default async function documentProposalCreator(
  ctx: Context,
  {
    document: { id: documentId },
    proposalId,
    sessionId,
    title,
    rationale,
    text,
    editMode,
    findText,
    editorVersion,
  }: Props
): Promise<{ proposal: Proposal; patch: ProposalPatch }> {
  const { user, type: authType, clientName } = ctx.auth;
  const { transaction } = ctx;

  // Serialize concurrent submits and accepts for the same document by taking
  // the document row lock first — proposal lookup, sequence reservation, and
  // fork computation below all rely on this exclusivity.
  const document = await Document.unscoped().findOne({
    attributes: ["id", "teamId", "state", "content", "text"],
    where: { id: documentId },
    transaction,
    lock: transaction.LOCK.NO_KEY_UPDATE,
    rejectOnEmpty: true,
  });

  let proposal: Proposal | null;
  let isNewProposal = false;

  if (proposalId) {
    proposal = await Proposal.findOne({
      where: { id: proposalId, documentId: document.id },
      transaction,
      rejectOnEmpty: true,
    });
    authorize(user, "update", proposal);
  } else {
    proposal = await Proposal.findOne({
      where: { documentId: document.id, authorId: user.id, sessionId },
      transaction,
    });

    if (!proposal) {
      if (!title) {
        throw ValidationError("title is required when creating a proposal");
      }

      const id = uuidv4();
      proposal = await Proposal.createWithCtx(ctx, {
        id,
        documentId: document.id,
        teamId: document.teamId,
        authorId: user.id,
        sessionId,
        title,
        rationale: rationale ?? null,
        yjsClientId: Proposal.deriveYjsClientId(id),
        editorVersion: editorVersion ?? null,
        sourceMetadata: authType ? { authType, clientName } : null,
      });
      proposal.author = user;
      isNewProposal = true;
    }
  }

  // Documents that have never been edited collaboratively have no Yjs state.
  // Create it from content now, mirroring the collaboration server, so the
  // proposal's updates share a history with the future live document.
  let state = document.state;
  if (!state) {
    state = ProsemirrorHelper.toState(
      ProsemirrorHelper.toYDoc(document.content ?? document.text ?? "")
    );
    await document.update(
      { state },
      { silent: true, hooks: false, transaction }
    );
  }

  const patches = await ProposalPatch.findAll({
    where: { proposalId: proposal.id },
    order: [["sequence", "ASC"]],
    transaction,
  });
  const sequence = (patches.at(-1)?.sequence ?? -1) + 1;
  const pending = patches.filter(
    (patch) => patch.status === ProposalPatchStatus.Pending
  );

  const fork = ProposalHelper.rehydrateFork(
    state,
    pending,
    proposal.yjsClientId
  );
  const forkNode = ProposalHelper.toNode(fork);
  const proposedNode = DocumentHelper.applyMarkdownToNode(
    forkNode,
    text,
    editMode,
    findText
  );

  if (proposedNode.eq(forkNode)) {
    throw ValidationError(
      "The proposed edit resulted in no changes to the document"
    );
  }

  // Match the normalized form of a direct edit to the document.
  const normalizedNode = withTrailingNode(
    ProsemirrorHelper.assignMissingIds(
      ProsemirrorHelper.assignMentionActors(proposedNode, user.id, forkNode)
    )
  );

  // A state vector does not filter deletions. Capture only this edit so that
  // accepting it cannot reapply a deletion withdrawn from an earlier patch.
  const updates: Uint8Array[] = [];
  fork.on("update", (update) => updates.push(update));
  updateYFragment(fork, fork.getXmlFragment("default"), normalizedNode, {
    mapping: new Map(),
    isOMark: new Map(),
  });

  const patch = await ProposalPatch.create(
    {
      proposalId: proposal.id,
      documentId: document.id,
      teamId: document.teamId,
      userId: user.id,
      sequence,
      updateData: Buffer.from(Y.mergeUpdates(updates)),
      status: ProposalPatchStatus.Pending,
    },
    { transaction }
  );

  // A new proposal already published a create event.
  if (!isNewProposal) {
    proposal.changed("updatedAt", true);
    await proposal.saveWithCtx(ctx);
  }

  return { proposal, patch };
}
