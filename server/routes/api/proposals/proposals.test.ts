import {
  CollectionPermission,
  ProposalPatchStatus,
  TextEditMode,
} from "@shared/types";
import documentProposalCreator from "@server/commands/documentProposalCreator";
import { Document, ProposalPatch } from "@server/models";
import {
  buildCollection,
  buildDocument,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { getTestServer, withAPIContext } from "@server/test/support";

const server = getTestServer();

async function buildProposal(options?: {
  /** Permission of the collection the document belongs to. */
  permission?: CollectionPermission;
}) {
  const team = await buildTeam();
  const author = await buildUser({ teamId: team.id });
  const reviewer = await buildUser({ teamId: team.id });
  const collection = await buildCollection({
    teamId: team.id,
    userId: reviewer.id,
    permission: options?.permission,
  });
  const document = await buildDocument({
    teamId: team.id,
    userId: reviewer.id,
    collectionId: collection.id,
    text: "Original content",
  });

  const { proposal, patch } = await withAPIContext(author, (ctx) =>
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

  return { team, author, reviewer, document, proposal, patch };
}

describe("#proposals.list", () => {
  it("should require authentication", async () => {
    const res = await server.post("/api/proposals.list");
    expect(res.status).toEqual(401);
  });

  it("should return pending proposals for a document", async () => {
    const { reviewer, document, proposal } = await buildProposal();

    const res = await server.post("/api/proposals.list", reviewer, {
      body: { documentId: document.id },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
    expect(body.data[0].id).toEqual(proposal.id);
    expect(body.data[0].title).toEqual("Improve wording");
    expect(body.data[0].patches.length).toEqual(1);
    expect(body.data[0].patches[0].status).toEqual(ProposalPatchStatus.Pending);
  });

  it("returns the full count and distinct pages for the history sidebar", async () => {
    const { author, reviewer, document, proposal } = await buildProposal();
    const ids = [proposal.id];
    for (const sessionId of ["run-2", "run-3"]) {
      const result = await withAPIContext(author, (ctx) =>
        documentProposalCreator(ctx, {
          document,
          sessionId,
          title: "Another edit",
          text: "New content",
        })
      );
      ids.push(result.proposal.id);
    }

    for (const [offset, id] of ids.entries()) {
      const res = await server.post("/api/proposals.list", reviewer, {
        headers: { "x-client-version": "1.0.0" },
        body: { documentId: document.id, limit: 1, offset },
      });
      const body = await res.json();

      expect(res.status).toEqual(200);
      expect(body.pagination.total).toEqual(ids.length);
      expect(body.data).toMatchObject([{ id }]);
    }
  });
});

describe("#proposals.info", () => {
  it("should return the proposal with patches", async () => {
    const { reviewer, proposal } = await buildProposal();

    const res = await server.post("/api/proposals.info", reviewer, {
      body: { id: proposal.id },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.id).toEqual(proposal.id);
    expect(body.data.patches.length).toEqual(1);
  });
});

describe("#proposals.diff", () => {
  it("should return live and proposed documents with patch ranges", async () => {
    const { reviewer, proposal, patch } = await buildProposal();

    const res = await server.post("/api/proposals.diff", reviewer, {
      body: { id: proposal.id },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.liveDoc.type).toEqual("doc");
    expect(body.data.proposedDoc.type).toEqual("doc");
    expect(JSON.stringify(body.data.proposedDoc)).toContain("Changed content");
    expect(JSON.stringify(body.data.liveDoc)).not.toContain("Changed content");
    expect(body.data.perPatchRanges.length).toEqual(1);
    expect(body.data.perPatchRanges[0].patchId).toEqual(patch.id);
  });
});

describe("#proposals.accept", () => {
  it("should apply the proposal for a user with update access", async () => {
    const { reviewer, document, proposal } = await buildProposal();

    const res = await server.post("/api/proposals.accept", reviewer, {
      body: { id: proposal.id },
    });

    expect(res.status).toEqual(200);

    const updated = await Document.findByPk(document.id);
    expect(updated!.text).toContain("Changed content");
  });

  it("should always apply the whole proposal", async () => {
    const { reviewer, document, proposal } = await buildProposal();

    const res = await server.post("/api/proposals.accept", reviewer, {
      body: { id: proposal.id, patchIds: [] },
    });

    expect(res.status).toEqual(200);

    const updated = await Document.findByPk(document.id);
    expect(updated!.text).toContain("Changed content");
  });

  it("should not allow a comment-only author to accept their own proposal", async () => {
    const { author, proposal } = await buildProposal({
      permission: CollectionPermission.Read,
    });

    const res = await server.post("/api/proposals.accept", author, {
      body: { id: proposal.id },
    });

    expect(res.status).toEqual(403);
  });
});

describe("#proposals.reject", () => {
  it("should allow the author to withdraw their own proposal", async () => {
    const { author, proposal, patch } = await buildProposal({
      permission: CollectionPermission.Read,
    });

    const res = await server.post("/api/proposals.reject", author, {
      body: { id: proposal.id },
    });

    expect(res.status).toEqual(200);

    const updated = await ProposalPatch.findByPk(patch.id);
    expect(updated!.status).toEqual(ProposalPatchStatus.Rejected);
  });

  it("should not allow another comment-only user to reject", async () => {
    const { team, proposal } = await buildProposal({
      permission: CollectionPermission.Read,
    });
    const other = await buildUser({ teamId: team.id });

    const res = await server.post("/api/proposals.reject", other, {
      body: { id: proposal.id },
    });

    expect(res.status).toEqual(403);
  });
});
