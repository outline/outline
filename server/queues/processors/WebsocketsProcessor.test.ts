import type { Server } from "socket.io";
import { CollectionPermission, TextEditMode } from "@shared/types";
import documentProposalCreator from "@server/commands/documentProposalCreator";
import documentProposalRejecter from "@server/commands/documentProposalRejecter";
import type { Document, Proposal } from "@server/models";
import { GroupMembership } from "@server/models";
import {
  buildAdmin,
  buildCollection,
  buildDocument,
  buildGroup,
  buildGroupUser,
  buildShare,
  buildUser,
} from "@server/test/factories";
import { withContext } from "@server/test/support";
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
  const processor = new WebsocketsProcessor();

  describe("collections.remove_group", () => {
    const setup = async () => {
      const admin = await buildAdmin();
      const teamId = admin.teamId;
      const collection = await buildCollection({
        teamId,
        userId: admin.id,
        permission: null,
      });
      const removedGroup = await buildGroup({ teamId, userId: admin.id });
      const otherGroup = await buildGroup({ teamId, userId: admin.id });
      await GroupMembership.create({
        groupId: otherGroup.id,
        collectionId: collection.id,
        createdById: admin.id,
        permission: CollectionPermission.Read,
      });
      const user = await buildUser({ teamId });
      await buildGroupUser({
        groupId: removedGroup.id,
        userId: user.id,
        teamId,
      });
      await buildGroupUser({ groupId: otherGroup.id, userId: user.id, teamId });

      const socketio = {
        to: () => ({ emit: vi.fn() }),
        in: vi.fn(() => ({ socketsLeave: vi.fn() })),
      };
      const perform = () =>
        processor.perform(
          {
            name: "collections.remove_group",
            teamId,
            actorId: admin.id,
            ip: null,
            collectionId: collection.id,
            modelId: removedGroup.id,
            data: { membershipId: "membership-id" },
          },
          socketio as unknown as Server
        );

      return { otherGroup, user, socketio, perform };
    };

    it("should keep users with access through another group", async () => {
      const { socketio, perform } = await setup();

      await perform();

      expect(socketio.in).not.toHaveBeenCalled();
    });

    it("should remove users whose other group was deleted", async () => {
      const { otherGroup, user, socketio, perform } = await setup();
      await otherGroup.destroy();

      await perform();

      expect(socketio.in).toHaveBeenCalledWith(`user-${user.id}`);
    });
  });

  describe("shares.create", () => {
    const setup = async (publishedAt: Date | null) => {
      const user = await buildUser();
      const collection = await buildCollection({
        teamId: user.teamId,
        userId: user.id,
      });
      const document = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        collectionId: collection.id,
        publishedAt,
      });
      const share = await buildShare({
        teamId: user.teamId,
        userId: user.id,
        documentId: document.id,
      });
      const emit = vi.fn();
      const except = vi.fn(() => ({ emit }));
      const socketio = { to: vi.fn(() => ({ except })) };

      await processor.perform(
        {
          name: "shares.create",
          teamId: user.teamId,
          actorId: user.id,
          ip: null,
          documentId: document.id,
          modelId: share.id,
        },
        socketio as unknown as Server
      );

      return { user, collection, socketio, emit };
    };

    it("should send published document shares to the collection", async () => {
      const { collection, socketio, emit } = await setup(new Date());

      expect(socketio.to).toHaveBeenCalledWith([`collection-${collection.id}`]);
      expect(emit).toHaveBeenCalled();
    });

    it("should not send draft shares to the collection", async () => {
      const { user, socketio } = await setup(null);

      expect(socketio.to).toHaveBeenCalledWith([`user-${user.id}`]);
    });
  });

  describe("proposals", () => {
    it("should send proposal updates to users that can read the document", async () => {
      const author = await buildUser();
      const document = await buildDocument({
        teamId: author.teamId,
        userId: author.id,
        text: "Original content",
      });
      const { proposal } = await withContext(author, (ctx) =>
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
      const { proposal } = await withContext(author, (ctx) =>
        documentProposalCreator(ctx, {
          document,
          sessionId: "run-1",
          title: "Improve wording",
          text: "Changed content",
          editMode: TextEditMode.Patch,
          findText: "Original content",
        })
      );
      await withContext(author, (ctx) =>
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
