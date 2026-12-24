import type { Proposal, ProposalPatch } from "@server/models";
import presentUser from "./user";

/**
 * Presents a proposal patch for an API response. The Yjs update bytes are
 * intentionally omitted — clients consume proposals through the diff endpoint.
 *
 * @param patch - the patch to present.
 * @returns the presented patch object.
 */
export function presentProposalPatch(patch: ProposalPatch) {
  return {
    id: patch.id,
    proposalId: patch.proposalId,
    documentId: patch.documentId,
    userId: patch.userId,
    sequence: patch.sequence,
    status: patch.status,
    resolvedById: patch.resolvedById,
    resolvedAt: patch.resolvedAt,
    createdAt: patch.createdAt,
    updatedAt: patch.updatedAt,
  };
}

/**
 * Presents a proposal for an API response.
 *
 * @param proposal - the proposal to present.
 * @param options - optional presenter options.
 * @returns the presented proposal object.
 */
export default function presentProposal(
  proposal: Proposal,
  options: {
    /** Patches to include with the proposal. */
    patches?: ProposalPatch[];
  } = {}
) {
  return {
    id: proposal.id,
    documentId: proposal.documentId,
    sessionId: proposal.sessionId,
    title: proposal.title,
    rationale: proposal.rationale,
    sourceMetadata: proposal.sourceMetadata
      ? {
          authType: proposal.sourceMetadata.authType,
          clientName: proposal.sourceMetadata.clientName,
        }
      : null,
    author: presentUser(proposal.author),
    authorId: proposal.authorId,
    createdAt: proposal.createdAt,
    updatedAt: proposal.updatedAt,
    ...(options.patches && {
      patches: options.patches.map(presentProposalPatch),
    }),
  };
}
