import Router from "@koa/router";
import * as Y from "yjs";
import { ProposalPatchStatus } from "@shared/types";
import documentProposalAcceptor from "@server/commands/documentProposalAcceptor";
import documentProposalRejecter from "@server/commands/documentProposalRejecter";
import auth from "@server/middlewares/authentication";
import { rateLimiter } from "@server/middlewares/rateLimiter";
import { transaction } from "@server/middlewares/transaction";
import validate from "@server/middlewares/validate";
import { Document, Proposal, ProposalPatch } from "@server/models";
import { ProposalHelper } from "@server/models/helpers/ProposalHelper";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import { authorize } from "@server/policies";
import presentProposal, {
  presentProposalPatch,
} from "@server/presenters/proposal";
import { presentPolicies } from "@server/presenters";
import type { Context } from "@server/types";
import { RateLimiterStrategy } from "@server/utils/RateLimiter";
import pagination from "../middlewares/pagination";
import * as T from "./schema";

const router = new Router();

router.post(
  "proposals.list",
  auth(),
  pagination(),
  validate(T.ProposalsListSchema),
  async (ctx: Context<T.ProposalsListReq>) => {
    const { documentId } = ctx.input.body;
    const { user } = ctx.auth;

    const document = await Document.findByPkWithCtx(ctx, documentId, {
      includeContent: false,
      includeViews: false,
      rejectOnEmpty: true,
    });
    authorize(user, "listProposals", document);

    const { rows: proposals, count } = await Proposal.findAndCountAll({
      where: { documentId: document.id },
      order: [
        ["createdAt", "ASC"],
        ["id", "ASC"],
      ],
      offset: ctx.state.pagination.offset,
      limit: ctx.state.pagination.limit,
    });

    const patches = await ProposalPatch.findAll({
      where: { proposalId: proposals.map((proposal) => proposal.id) },
      order: [["sequence", "ASC"]],
    });

    ctx.body = {
      pagination: { ...ctx.state.pagination, total: count },
      data: proposals.map((proposal) =>
        presentProposal(proposal, {
          patches: patches.filter((patch) => patch.proposalId === proposal.id),
        })
      ),
      policies: presentPolicies(user, proposals),
    };
  }
);

router.post(
  "proposals.info",
  auth(),
  validate(T.ProposalsInfoSchema),
  async (ctx: Context<T.ProposalsInfoReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;

    const proposal = await Proposal.findByPk(id, {
      rejectOnEmpty: true,
    });
    authorize(user, "read", proposal);

    const document = await Document.findByPkWithCtx(ctx, proposal.documentId, {
      includeContent: false,
      includeViews: false,
      rejectOnEmpty: true,
    });
    authorize(user, "listProposals", document);

    const patches = await ProposalPatch.findAll({
      where: { proposalId: proposal.id },
      order: [["sequence", "ASC"]],
    });

    ctx.body = {
      data: presentProposal(proposal, { patches }),
      policies: presentPolicies(user, [proposal]),
    };
  }
);

router.post(
  "proposals.diff",
  auth(),
  validate(T.ProposalsDiffSchema),
  async (ctx: Context<T.ProposalsDiffReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;

    const proposal = await Proposal.findByPk(id, {
      rejectOnEmpty: true,
    });
    authorize(user, "read", proposal);

    const document = await Document.findByPkWithCtx(ctx, proposal.documentId, {
      includeViews: false,
      includeState: true,
      rejectOnEmpty: true,
    });
    authorize(user, "listProposals", document);

    const pending = await ProposalPatch.findAll({
      where: {
        proposalId: proposal.id,
        status: ProposalPatchStatus.Pending,
      },
      order: [["sequence", "ASC"]],
    });

    // Documents never edited collaboratively have no state — derive an
    // equivalent baseline from content for diffing purposes only.
    const state =
      document.state ??
      ProsemirrorHelper.toState(
        ProsemirrorHelper.toYDoc(document.content ?? document.text ?? "")
      );

    const ydoc = ProposalHelper.rehydrateFork(state, []);
    let before = ProposalHelper.toNode(ydoc);
    const liveDoc = before.toJSON();

    // Replay each pending patch, recording the changed range it introduces so
    // the client can offer per-patch review controls.
    const perPatchRanges = [];
    for (const patch of pending) {
      Y.applyUpdate(ydoc, patch.updateData);
      const after = ProposalHelper.toNode(ydoc);
      const from = before.content.findDiffStart(after.content);
      const end = before.content.findDiffEnd(after.content);
      perPatchRanges.push({
        patchId: patch.id,
        sequence: patch.sequence,
        from,
        to: end && from !== null ? Math.max(from, end.b) : null,
      });
      before = after;
    }

    ctx.body = {
      data: {
        liveDoc,
        proposedDoc: before.toJSON(),
        perPatchRanges,
      },
    };
  }
);

router.post(
  "proposals.accept",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.ProposalsAcceptSchema),
  transaction(),
  async (ctx: Context<T.ProposalsAcceptReq>) => {
    const { id } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const proposal = await Proposal.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
    });

    const document = await Document.findByPkWithCtx(ctx, proposal.documentId, {
      includeContent: false,
      includeViews: false,
      rejectOnEmpty: true,
    });
    authorize(user, "acceptProposal", document);

    const accepted = await documentProposalAcceptor(ctx, { proposal });

    ctx.body = {
      data: {
        proposal: presentProposal(proposal),
        patches: accepted.map(presentProposalPatch),
      },
    };
  }
);

router.post(
  "proposals.reject",
  rateLimiter(RateLimiterStrategy.TwentyFivePerMinute),
  auth(),
  validate(T.ProposalsRejectSchema),
  transaction(),
  async (ctx: Context<T.ProposalsRejectReq>) => {
    const { id, patchIds } = ctx.input.body;
    const { user } = ctx.auth;
    const { transaction } = ctx;

    const proposal = await Proposal.findByPk(id, {
      transaction,
      rejectOnEmpty: true,
    });

    // The author may withdraw their own pending work; anyone else needs
    // update permission on the document to reject.
    if (user.id === proposal.authorId) {
      authorize(user, "withdraw", proposal);
    } else {
      const document = await Document.findByPkWithCtx(
        ctx,
        proposal.documentId,
        {
          includeContent: false,
          includeViews: false,
          rejectOnEmpty: true,
        }
      );
      authorize(user, "rejectProposal", document);
    }

    const resolved = await documentProposalRejecter(ctx, {
      proposal,
      patchIds,
    });

    ctx.body = {
      data: {
        proposal: presentProposal(proposal),
        patches: resolved.map(presentProposalPatch),
      },
    };
  }
);

export default router;
