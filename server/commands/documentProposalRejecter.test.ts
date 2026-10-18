import { TextEditMode, ProposalPatchStatus } from "@shared/types";
import { Event, Proposal } from "@server/models";
import { buildDocument, buildUser } from "@server/test/factories";
import { withAPIContext } from "@server/test/support";
import documentProposalCreator from "./documentProposalCreator";
import documentProposalRejecter from "./documentProposalRejecter";

describe("documentProposalRejecter", () => {
  it("should reject pending patches and soft-delete the proposal", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Original content",
    });
    const originalText = document.text;

    const { proposal, patch } = await withAPIContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Improve wording",
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      })
    );

    await withAPIContext(reviewer, (ctx) =>
      documentProposalRejecter(ctx, { proposal })
    );

    await patch.reload();
    expect(patch.status).toEqual(ProposalPatchStatus.Rejected);
    expect(patch.resolvedById).toEqual(reviewer.id);

    await document.reload();
    expect(document.text).toEqual(originalText);

    const deleted = await Proposal.findByPk(proposal.id, { paranoid: false });
    expect(deleted!.deletedAt).toBeTruthy();

    const event = await Event.findLatest({ teamId: author.teamId });
    expect(event!.name).toEqual("proposals.reject");
  });

  it("should emit a withdraw event when the author rejects their own proposal", async () => {
    const author = await buildUser();
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Original content",
    });

    const { proposal } = await withAPIContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Improve wording",
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      })
    );

    await withAPIContext(author, (ctx) =>
      documentProposalRejecter(ctx, { proposal })
    );

    const event = await Event.findLatest({ teamId: author.teamId });
    expect(event!.name).toEqual("proposals.withdraw");
  });

  it("should mark patches that depend on a rejected patch as stale", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Original content",
    });

    const first = await withAPIContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Iterate",
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      })
    );

    // The second patch edits content introduced by the first patch, so it
    // cannot survive the first patch's rejection.
    const second = await withAPIContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        text: "Changed content again",
        editMode: TextEditMode.Patch,
        findText: "Changed content",
      })
    );

    await withAPIContext(reviewer, (ctx) =>
      documentProposalRejecter(ctx, {
        proposal: first.proposal,
        patchIds: [first.patch.id],
      })
    );

    await first.patch.reload();
    await second.patch.reload();
    expect(first.patch.status).toEqual(ProposalPatchStatus.Rejected);
    expect(second.patch.status).toEqual(ProposalPatchStatus.Stale);

    const deleted = await Proposal.findByPk(first.proposal.id, {
      paranoid: false,
    });
    expect(deleted!.deletedAt).toBeTruthy();
  });
});
