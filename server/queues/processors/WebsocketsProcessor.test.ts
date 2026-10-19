import type { Server } from "socket.io";
import { TextEditMode } from "@shared/types";
import documentProposalCreator from "@server/commands/documentProposalCreator";
import documentProposalRejecter from "@server/commands/documentProposalRejecter";
import type { Document, Proposal } from "@server/models";
import { buildDocument, buildUser } from "@server/test/factories";
import { withAPIContext } from "@server/test/support";
import type { ProposalEvent } from "@server/types";
import WebsocketsProcessor from "./WebsocketsProcessor";

/**
 * Builds a socket.io server double that records emitted events.
 *
 * @returns the server double and the spies for its emit calls.
 */
function buildSocketServer() {
  const emit = vi.fn();
  const to = vi.fn(() => ({ emit }));
  return { server: { to } as unknown as Server, to, emit };
}

/**
 * Builds a proposal event for the given proposal.
 *
 * @param name the event name.
 * @param proposal the proposal.
 * @param document the document the proposal targets.
 * @returns the event.
 */
function buildProposalEvent(
  name: ProposalEvent["name"],
  proposal: Proposal,
  document: Document
): ProposalEvent {
  return {
    name,
    modelId: proposal.id,
    documentId: document.id,
    collectionId: document.collectionId,
    teamId: document.teamId,
    actorId: proposal.authorId,
    ip: "127.0.0.1",
  };
}

describe("WebsocketsProcessor", () => {
  describe("proposals", () => {
    it("should send proposal updates to users that can read the document", async () => {
      const author = await buildUser();
      const document = await buildDocument({
        teamId: author.teamId,
        userId: author.id,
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
      const { server, to, emit } = buildSocketServer();

      await new WebsocketsProcessor().perform(
        buildProposalEvent("proposals.create", proposal, document),
        server
      );

      expect(to).toHaveBeenCalledWith(
        expect.arrayContaining([
          `user-${author.id}`,
          `collection-${document.collectionId}`,
        ])
      );
      expect(emit).toHaveBeenCalledWith(
        "proposals.update",
        expect.objectContaining({
          id: proposal.id,
          patches: [expect.objectContaining({ sequence: 0 })],
        })
      );
    });

    it("should send a delete when the proposal no longer exists", async () => {
      const author = await buildUser();
      const document = await buildDocument({
        teamId: author.teamId,
        userId: author.id,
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
      const { server, emit } = buildSocketServer();

      await new WebsocketsProcessor().perform(
        buildProposalEvent("proposals.withdraw", proposal, document),
        server
      );

      expect(emit).toHaveBeenCalledWith("proposals.delete", {
        modelId: proposal.id,
      });
    });
  });
});
