import { TextEditMode, ProposalPatchStatus } from "@shared/types";
import { Document, Event, ProposalPatch } from "@server/models";
import { ProposalHelper } from "@server/models/helpers/ProposalHelper";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import { buildDocument, buildUser } from "@server/test/factories";
import { withContext } from "@server/test/support";
import documentProposalCreator from "./documentProposalCreator";

describe("documentProposalCreator", () => {
  it("should create a proposal and pending patch without modifying the document", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      text: "Original content",
    });
    const originalText = document.text;

    const { proposal, patch } = await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Improve wording",
        rationale: "Clearer phrasing",
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      })
    );

    expect(proposal.title).toEqual("Improve wording");
    expect(proposal.authorId).toEqual(user.id);
    expect(proposal.sessionId).toEqual("run-1");
    expect(patch.sequence).toEqual(0);
    expect(patch.status).toEqual(ProposalPatchStatus.Pending);
    expect(patch.updateData.length).toBeGreaterThan(0);

    await document.reload();
    expect(document.text).toEqual(originalText);
  });

  it("should group subsequent edits from the same session into one proposal", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      text: "First paragraph\n\nSecond paragraph",
    });

    const first = await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Rewrite",
        text: "First changed",
        editMode: TextEditMode.Patch,
        findText: "First paragraph",
      })
    );

    const second = await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        text: "Second changed",
        editMode: TextEditMode.Patch,
        findText: "Second paragraph",
      })
    );

    expect(second.proposal.id).toEqual(first.proposal.id);
    expect(second.patch.sequence).toEqual(1);

    const patches = await ProposalPatch.findAll({
      where: { proposalId: first.proposal.id },
    });
    expect(patches.length).toEqual(2);
  });

  it("should publish an update event when a patch is added to an existing proposal", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      text: "First paragraph\n\nSecond paragraph",
    });

    const first = await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Rewrite",
        text: "First changed",
        editMode: TextEditMode.Patch,
        findText: "First paragraph",
      })
    );
    const createdAt = first.proposal.updatedAt;

    await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        text: "Second changed",
        editMode: TextEditMode.Patch,
        findText: "Second paragraph",
      })
    );

    const events = await Event.findAll({
      where: { modelId: first.proposal.id },
      order: [["createdAt", "ASC"]],
    });
    expect(events.map((event) => event.name)).toEqual([
      "proposals.create",
      "proposals.update",
    ]);

    await first.proposal.reload();
    expect(first.proposal.updatedAt.getTime()).toBeGreaterThan(
      createdAt.getTime()
    );
  });

  it("should attribute new mentions to the author", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      text: "Original content",
    });

    const { proposal, patch } = await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Add mention",
        text: `@[Writer](mention://user/${user.id})`,
        editMode: TextEditMode.Patch,
        findText: "Original content",
      })
    );

    const saved = await Document.findByPk(document.id, {
      includeState: true,
      rejectOnEmpty: true,
    });
    assert.isOk(saved.state);
    const fork = ProposalHelper.rehydrateFork(saved.state, [patch]);
    const mentions = ProsemirrorHelper.parseMentions(
      ProposalHelper.toNode(fork)
    );
    expect(proposal.authorId).toEqual(user.id);
    expect(mentions).toEqual([
      expect.objectContaining({ modelId: user.id, actorId: user.id }),
    ]);
  });

  it("should keep separate sessions in separate proposals", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      text: "First paragraph\n\nSecond paragraph",
    });

    const first = await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Run one",
        text: "First changed",
        editMode: TextEditMode.Patch,
        findText: "First paragraph",
      })
    );

    const second = await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-2",
        title: "Run two",
        text: "Second changed",
        editMode: TextEditMode.Patch,
        findText: "Second paragraph",
      })
    );

    expect(second.proposal.id).not.toEqual(first.proposal.id);
    expect(second.proposal.yjsClientId).not.toEqual(first.proposal.yjsClientId);
  });

  it("should require a title when creating a proposal", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      text: "Original content",
    });

    await expect(
      withContext(user, (ctx) =>
        documentProposalCreator(ctx, {
          document,
          sessionId: "run-1",
          text: "Changed content",
        })
      )
    ).rejects.toThrow("title is required");
  });

  it("should reject a no-op edit", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      text: "Original content",
    });

    await expect(
      withContext(user, (ctx) =>
        documentProposalCreator(ctx, {
          document,
          sessionId: "run-1",
          title: "No-op",
          text: "Original content",
          editMode: TextEditMode.Patch,
          findText: "Original content",
        })
      )
    ).rejects.toThrow("no changes");
  });

  it("should base each patch on the fork including earlier pending patches", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      text: "Original content",
    });

    await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        title: "Iterate",
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      })
    );

    // The text only exists in the fork, so resolving findText against it
    // proves the second patch is computed against the rehydrated fork.
    const { patch } = await withContext(user, (ctx) =>
      documentProposalCreator(ctx, {
        document,
        sessionId: "run-1",
        text: "Changed content again",
        editMode: TextEditMode.Patch,
        findText: "Changed content",
      })
    );

    expect(patch.sequence).toEqual(1);
  });
});
