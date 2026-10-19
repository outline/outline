import {
  AuthenticationType,
  ProposalPatchStatus,
  Scope,
  TextEditMode,
} from "@shared/types";
import documentProposalCreator from "@server/commands/documentProposalCreator";
import type { User } from "@server/models";
import { Document, Event, Proposal, ProposalPatch } from "@server/models";
import {
  buildDocument,
  buildOAuthAuthentication,
  buildOAuthClient,
  buildUser,
} from "@server/test/factories";
import { buildOAuthUser, callMcpTool } from "@server/test/McpHelper";
import { getTestServer, withAPIContext } from "@server/test/support";

const server = getTestServer();

/**
 * Creates a document with a pending proposal authored by the given user.
 *
 * @param author the user that authors the proposal.
 * @returns the created proposal.
 */
async function buildPendingProposal(author: User) {
  const document = await buildDocument({
    teamId: author.teamId,
    userId: author.id,
    text: "First paragraph\n\nSecond paragraph",
  });

  const { proposal } = await withAPIContext(author, (ctx) =>
    documentProposalCreator(ctx, {
      document,
      sessionId: "run-1",
      title: "Rewrite",
      text: "First changed",
      editMode: TextEditMode.Patch,
      findText: "First paragraph",
    })
  );
  return proposal;
}

describe("propose_document_update", () => {
  it("creates a proposal without changing the document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "Original content",
    });

    const res = await callMcpTool(
      server,
      accessToken,
      "propose_document_update",
      {
        id: document.id,
        title: "Improve wording",
        rationale: "Clearer phrasing",
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      }
    );

    expect(res?.result?.isError).not.toBe(true);
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
    expect(data.proposalTitle).toEqual("Improve wording");
    expect(data.sequence).toEqual(0);
    expect(data.status).toEqual(ProposalPatchStatus.Pending);

    const proposal = await Proposal.findByPk(data.proposalId);
    expect(proposal?.rationale).toEqual("Clearer phrasing");
    const reloaded = await Document.findByPk(document.id);
    expect(reloaded?.text).toEqual(document.text);
  });

  it("records the name of the OAuth client on the proposal", async () => {
    const user = await buildUser();
    const oauthClient = await buildOAuthClient({
      teamId: user.teamId,
      name: "Claude",
    });
    const auth = await buildOAuthAuthentication({
      user,
      oauthClientId: oauthClient.id,
      scope: [Scope.Read, Scope.Write, Scope.Create],
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "Original content",
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "propose_document_update",
      {
        id: document.id,
        title: "Improve wording",
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      }
    );

    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
    const proposal = await Proposal.findByPk(data.proposalId);
    expect(proposal?.sourceMetadata).toEqual({
      authType: AuthenticationType.MCP,
      clientName: "Claude",
    });
  });

  it("groups edits from the same token into one proposal", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "First paragraph\n\nSecond paragraph",
    });

    const first = await callMcpTool(
      server,
      accessToken,
      "propose_document_update",
      {
        id: document.id,
        title: "Rewrite",
        text: "First changed",
        editMode: TextEditMode.Patch,
        findText: "First paragraph",
      }
    );
    const second = await callMcpTool(
      server,
      accessToken,
      "propose_document_update",
      {
        id: document.id,
        text: "Second changed",
        editMode: TextEditMode.Patch,
        findText: "Second paragraph",
      }
    );

    const firstData = JSON.parse(first?.result?.content?.[0]?.text ?? "{}");
    const secondData = JSON.parse(second?.result?.content?.[0]?.text ?? "{}");
    expect(secondData.proposalId).toEqual(firstData.proposalId);
    expect(secondData.sequence).toEqual(1);
  });

  it("requires a title when the edit creates a proposal", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "Original content",
    });

    const res = await callMcpTool(
      server,
      accessToken,
      "propose_document_update",
      {
        id: document.id,
        text: "Changed content",
        editMode: TextEditMode.Patch,
        findText: "Original content",
      }
    );

    expect(res?.result?.isError).toBe(true);
    expect(await Proposal.count({ where: { documentId: document.id } })).toBe(
      0
    );
  });

  it("does not allow a proposal on a document in another team", async () => {
    const { accessToken } = await buildOAuthUser();
    const document = await buildDocument({ text: "Original content" });

    const res = await callMcpTool(
      server,
      accessToken,
      "propose_document_update",
      {
        id: document.id,
        title: "Rewrite",
        text: "Changed content",
      }
    );

    expect(res?.result?.isError).toBe(true);
    expect(await Proposal.count({ where: { documentId: document.id } })).toBe(
      0
    );
  });

  it("is not available to a read-only token", async () => {
    const { user } = await buildOAuthUser();
    const auth = await buildOAuthAuthentication({
      user,
      scope: [Scope.Read],
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "Original content",
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "propose_document_update",
      { id: document.id, title: "Rewrite", text: "Changed content" }
    );

    expect(res?.error ?? res?.result?.isError).toBeTruthy();
    expect(await Proposal.count({ where: { documentId: document.id } })).toBe(
      0
    );
  });
});

describe("withdraw_proposal", () => {
  it("withdraws every pending patch of the author's proposal", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const proposal = await buildPendingProposal(user);

    const res = await callMcpTool(server, accessToken, "withdraw_proposal", {
      id: proposal.id,
    });

    expect(res?.result?.isError).not.toBe(true);
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
    expect(data.proposalId).toEqual(proposal.id);
    expect(data.patches).toEqual([
      expect.objectContaining({ status: ProposalPatchStatus.Rejected }),
    ]);

    expect(await Proposal.findByPk(proposal.id)).toBeNull();
    const event = await Event.findOne({
      where: { modelId: proposal.id, name: "proposals.withdraw" },
    });
    expect(event).not.toBeNull();
  });

  it("does not allow another user to withdraw the proposal", async () => {
    const { user: author } = await buildOAuthUser();
    const { accessToken } = await buildOAuthUser({
      teamId: author.teamId,
      role: "admin",
    });
    const proposal = await buildPendingProposal(author);

    const res = await callMcpTool(server, accessToken, "withdraw_proposal", {
      id: proposal.id,
    });

    expect(res?.result?.isError).toBe(true);
    const patches = await ProposalPatch.findAll({
      where: { proposalId: proposal.id },
    });
    expect(patches.map((patch) => patch.status)).toEqual([
      ProposalPatchStatus.Pending,
    ]);
  });

  it("is not available to a read-only token", async () => {
    const { user } = await buildOAuthUser();
    const auth = await buildOAuthAuthentication({
      user,
      scope: [Scope.Read],
    });
    const proposal = await buildPendingProposal(user);

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "withdraw_proposal",
      { id: proposal.id }
    );

    expect(res?.error ?? res?.result?.isError).toBeTruthy();
    expect(await Proposal.findByPk(proposal.id)).not.toBeNull();
  });
});
