import type { Server } from "socket.io";
import { CollectionPermission, TeamPreference } from "@shared/types";
import { GroupMembership } from "@server/models";
import {
  buildAdmin,
  buildCollection,
  buildDocument,
  buildGroup,
  buildGroupUser,
  buildShare,
  buildTeam,
  buildUser,
} from "@server/test/factories";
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

  describe("teams.update", () => {
    const setup = async (previous: number, next: number) => {
      const team = await buildTeam();
      const disconnectSockets = vi.fn();
      const socketio = {
        to: vi.fn(() => ({ emit: vi.fn() })),
        in: vi.fn(() => ({ disconnectSockets })),
      };
      await processor.perform(
        {
          name: "teams.update",
          teamId: team.id,
          actorId: team.id,
          ip: null,
          changes: {
            previous: {
              preferences: { [TeamPreference.SessionLengthDays]: previous },
            },
            attributes: {
              preferences: { [TeamPreference.SessionLengthDays]: next },
            },
          },
        },
        socketio as unknown as Server
      );
      return { team, socketio, disconnectSockets };
    };

    it("should reconnect the team when the session length is lowered", async () => {
      const { team, socketio, disconnectSockets } = await setup(30, 7);

      expect(socketio.in).toHaveBeenCalledWith(`team-${team.id}`);
      expect(disconnectSockets).toHaveBeenCalledWith(true);
    });

    it("should not reconnect the team when the session length is raised", async () => {
      const { socketio } = await setup(7, 30);

      expect(socketio.to).toHaveBeenCalled();
      expect(socketio.in).not.toHaveBeenCalled();
    });
  });
});
