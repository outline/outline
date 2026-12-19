import type { Server } from "socket.io";
import { CollectionPermission, DocumentPermission } from "@shared/types";
import { GroupMembership, UserMembership } from "@server/models";
import {
  buildAdmin,
  buildCollection,
  buildDocument,
  buildGroup,
  buildGroupUser,
  buildShare,
  buildUser,
} from "@server/test/factories";
import type { CollectionLinkEvent } from "@server/types";
import WebsocketsProcessor from "./WebsocketsProcessor";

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

  describe("collections.add_link", () => {
    it("should send link events to members of the parent document", async () => {
      const admin = await buildAdmin();
      const collection = await buildCollection({
        teamId: admin.teamId,
        userId: admin.id,
        permission: null,
      });
      const document = await buildDocument({
        teamId: admin.teamId,
        userId: admin.id,
        collectionId: collection.id,
      });
      const member = await buildUser({ teamId: admin.teamId });
      await UserMembership.create({
        documentId: document.id,
        userId: member.id,
        createdById: admin.id,
        permission: DocumentPermission.Read,
      });

      const emit = vi.fn();
      const to = vi.fn().mockReturnValue({ emit });
      const event: CollectionLinkEvent = {
        name: "collections.add_link",
        collectionId: collection.id,
        modelId: "4d3e6f2a-8b1c-4e5d-9f0a-1b2c3d4e5f60",
        teamId: admin.teamId,
        actorId: admin.id,
        ip: "127.0.0.1",
        data: { parentDocumentIds: [document.id] },
      };

      await processor.perform(event, { to } as unknown as Server);

      expect(to).toHaveBeenCalledWith(
        expect.arrayContaining([
          `collection-${collection.id}`,
          `user-${member.id}`,
        ])
      );
      expect(emit).toHaveBeenCalledWith(
        "entities",
        expect.objectContaining({ event: "collections.add_link" })
      );
    });
  });
});
