import { TextEditMode, ProposalPatchStatus } from "@shared/types";
import { Event, Proposal, ProposalPatch } from "@server/models";
import { buildDocument, buildUser } from "@server/test/factories";
import { withAPIContext } from "@server/test/support";
import documentProposalAcceptor from "./documentProposalAcceptor";
import documentProposalCreator from "./documentProposalCreator";
import documentUpdater from "./documentUpdater";

describe("documentProposalAcceptor", () => {
  it("should apply pending patches to the document and resolve the proposal", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Original content",
    });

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
      documentProposalAcceptor(ctx, { proposal })
    );

    await document.reload();
    expect(document.text).toContain("Changed content");
    expect(document.lastModifiedById).toEqual(author.id);

    await patch.reload();
    expect(patch.status).toEqual(ProposalPatchStatus.Accepted);
    expect(patch.resolvedById).toEqual(reviewer.id);
    expect(patch.resolvedAt).toBeTruthy();

    const deleted = await Proposal.findByPk(proposal.id, { paranoid: false });
    expect(deleted!.deletedAt).toBeTruthy();

    const event = await Event.findLatest({ teamId: author.teamId });
    expect(event!.name).toEqual("proposals.accept");
    expect(event!.modelId).toEqual(proposal.id);
  });

  it("should merge accepted patches with edits made after the proposal", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    let document = await buildDocument({
      teamId: author.teamId,
      text: "First paragraph\n\nSecond paragraph",
    });

    const { proposal } = await withAPIContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Rewrite second",
        text: "Second changed by agent",
        editMode: TextEditMode.Patch,
        findText: "Second paragraph",
      })
    );

    // A human edits a different part of the document before review.
    document = await withAPIContext(reviewer, (ctx) =>
      documentUpdater(ctx, {
        document,
        text: "First changed by human",
        editMode: TextEditMode.Patch,
        findText: "First paragraph",
      })
    );

    await withAPIContext(reviewer, (ctx) =>
      documentProposalAcceptor(ctx, { proposal })
    );

    await document.reload();
    expect(document.text).toContain("First changed by human");
    expect(document.text).toContain("Second changed by agent");
  });

  it("should throw when there are no pending patches", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Original content",
    });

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

    await ProposalPatch.update(
      { status: ProposalPatchStatus.Rejected },
      { where: { id: patch.id } }
    );

    await expect(
      withAPIContext(reviewer, (ctx) =>
        documentProposalAcceptor(ctx, { proposal })
      )
    ).rejects.toThrow("No pending patches");
  });
});
