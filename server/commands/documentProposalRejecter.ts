import { ProposalPatchStatus } from "@shared/types";
import { YjsDependencyHelper } from "@shared/utils/yjsDependencies";
import { ValidationError } from "@server/errors";
import type { Proposal } from "@server/models";
import { Document, Event, ProposalPatch } from "@server/models";
import type { Context } from "@server/types";

type Props = {
  /** The proposal whose patches are rejected. */
  proposal: Proposal;
  /** Reject only these patches, defaults to every pending patch. */
  patchIds?: string[];
};

/**
 * This command rejects a proposal's pending patches. No document state is
 * mutated — the fork view is recomputed from the remaining pending set on next
 * read. Pending patches that depend on a rejected patch's content are marked
 * stale, since they can no longer integrate.
 *
 * @param ctx The API context, must carry a transaction
 * @param props The proposal to reject
 * @returns the rejected and staled patches.
 * @throws ValidationError when the proposal has no pending patches to reject.
 */
export default async function documentProposalRejecter(
  ctx: Context,
  { proposal, patchIds }: Props
): Promise<ProposalPatch[]> {
  const { user } = ctx.auth;
  const { transaction } = ctx;

  // Take the document row lock so rejects serialize against concurrent
  // submits, which read the pending set when computing the fork view.
  await Document.unscoped().findOne({
    attributes: ["id"],
    where: { id: proposal.documentId },
    transaction,
    lock: transaction.LOCK.UPDATE,
    paranoid: false,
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

  const rejected = patchIds
    ? pending.filter((patch) => patchIds.includes(patch.id))
    : pending;

  if (rejected.length === 0) {
    throw ValidationError("No pending patches to reject");
  }

  const dependentIds = YjsDependencyHelper.computeDependents(
    pending.map((patch) => ({ id: patch.id, update: patch.updateData })),
    new Set(rejected.map((patch) => patch.id))
  );

  const resolved: ProposalPatch[] = [];
  for (const patch of pending) {
    if (rejected.includes(patch)) {
      patch.resolve(ProposalPatchStatus.Rejected, user);
    } else if (dependentIds.has(patch.id)) {
      patch.resolve(ProposalPatchStatus.Stale, user);
    } else {
      continue;
    }
    await patch.save({ transaction });
    resolved.push(patch);
  }

  const remaining = pending.filter(
    (patch) => patch.status === ProposalPatchStatus.Pending
  );
  if (remaining.length === 0) {
    await proposal.destroy({ transaction });
  } else {
    proposal.changed("updatedAt", true);
    await proposal.save({ transaction });
  }

  await Event.createFromContext(
    ctx,
    {
      name:
        user.id === proposal.authorId
          ? "proposals.withdraw"
          : "proposals.reject",
      modelId: proposal.id,
      documentId: proposal.documentId,
    },
    {},
    { transaction }
  );

  return resolved;
}
