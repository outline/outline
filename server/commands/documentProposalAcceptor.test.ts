import { TextEditMode, ProposalPatchStatus } from "@shared/types";
import { Document, Event, Proposal, ProposalPatch } from "@server/models";
import { buildDocument, buildUser } from "@server/test/factories";
import { withContext } from "@server/test/support";
import documentProposalAcceptor from "./documentProposalAcceptor";
import documentProposalCreator from "./documentProposalCreator";
import documentProposalRejecter from "./documentProposalRejecter";
import documentUpdater from "./documentUpdater";

describe("documentProposalAcceptor", () => {
  it("keeps the first proposal applicable when both callers read before initialization", async () => {
    const author = await buildUser();
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Original content",
    });
    const other = await Document.findByPk(document.id, {
      includeState: true,
      rejectOnEmpty: true,
    });
    const { proposal } = await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "first",
        title: "First edit",
        text: "First change",
      })
    );
    await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document: other,
        sessionId: "second",
        title: "Second edit",
        text: "Second change",
      })
    );

    await withContext(author, (ctx) =>
      documentProposalAcceptor(ctx, { proposal })
    );
    await document.reload();
    expect(document.text).toContain("First change");
  });

  it("does not apply a withdrawn deletion when accepting an independent patch", async () => {
    const author = await buildUser();
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Keep this text\n\nSecond paragraph",
    });
    const { proposal, patch } = await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run",
        title: "Edit two paragraphs",
        editMode: TextEditMode.Patch,
        findText: "this ",
        text: "",
      })
    );
    const second = await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run",
        editMode: TextEditMode.Patch,
        findText: "Second paragraph",
        text: "Updated paragraph",
      })
    );

    await withContext(author, (ctx) =>
      documentProposalRejecter(ctx, { proposal, patchIds: [patch.id] })
    );
    await proposal.reload();
    expect(proposal.updatedAt.getTime()).toBeGreaterThan(
      second.proposal.updatedAt.getTime()
    );

    await withContext(author, (ctx) =>
      documentProposalAcceptor(ctx, { proposal })
    );
    await document.reload();
    expect(document.text).toContain("Keep this text");
    expect(document.text).toContain("Updated paragraph");
  });

  it("should apply pending patches to the document and resolve the proposal", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Original content",
    });

    const { proposal, patch } = await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Improve wording",
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      })
    );

    await withContext(reviewer, (ctx) =>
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

    const { proposal } = await withContext(author, (ctx) =>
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
    document = await Document.findByPk(document.id, {
      includeState: true,
      rejectOnEmpty: true,
    });
    document = await withContext(reviewer, (ctx) =>
      documentUpdater(ctx, {
        document,
        text: "First changed by human",
        editMode: TextEditMode.Patch,
        findText: "First paragraph",
      })
    );

    await withContext(reviewer, (ctx) =>
      documentProposalAcceptor(ctx, { proposal })
    );

    await document.reload();
    expect(document.text).toContain("First changed by human");
    expect(document.text).toContain("Second changed by agent");
  });

  it("should apply every pending patch of the proposal", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    const document = await buildDocument({
      teamId: author.teamId,
      text: "First paragraph\n\nSecond paragraph",
    });

    const first = await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Rewrite",
        text: "First changed",
        editMode: TextEditMode.Patch,
        findText: "First paragraph",
      })
    );
    const second = await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        text: "Second changed",
        editMode: TextEditMode.Patch,
        findText: "Second paragraph",
      })
    );

    const accepted = await withContext(reviewer, (ctx) =>
      documentProposalAcceptor(ctx, { proposal: first.proposal })
    );

    expect(accepted.map((patch) => patch.id)).toEqual([
      first.patch.id,
      second.patch.id,
    ]);
    await document.reload();
    expect(document.text).toContain("First changed");
    expect(document.text).toContain("Second changed");
  });

  it("should not apply patches that can no longer integrate", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    const document = await buildDocument({
      teamId: author.teamId,
      text: "First paragraph\n\nSecond paragraph",
    });

    const first = await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Rewrite",
        text: "First changed",
        editMode: TextEditMode.Patch,
        findText: "First paragraph",
      })
    );
    await withContext(author, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        text: "Second changed",
        editMode: TextEditMode.Patch,
        findText: "Second paragraph",
      })
    );

    // Leaves a gap in the proposal's Yjs history before the second patch.
    first.patch.status = ProposalPatchStatus.Rejected;
    await first.patch.save();
    const originalText = document.text;

    await expect(
      withContext(reviewer, (ctx) =>
        documentProposalAcceptor(ctx, { proposal: first.proposal })
      )
    ).rejects.toThrow("The proposal can no longer be applied");

    await document.reload();
    expect(document.text).toEqual(originalText);
  });

  it("should throw when there are no pending patches", async () => {
    const author = await buildUser();
    const reviewer = await buildUser({ teamId: author.teamId });
    const document = await buildDocument({
      teamId: author.teamId,
      text: "Original content",
    });

    const { proposal, patch } = await withContext(author, (ctx) =>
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
      withContext(reviewer, (ctx) =>
        documentProposalAcceptor(ctx, { proposal })
      )
    ).rejects.toThrow("No pending patches");
  });
});
