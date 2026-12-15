import { faker } from "@faker-js/faker";
import { randomUUID } from "node:crypto";
import { CommentingAccess, TeamPreference } from "@shared/types";
import { createContext } from "@server/context";
import { sequelize } from "@server/storage/database";
import {
  buildDocument,
  buildGroup,
  buildGroupUser,
  buildSearchQuery,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import Document from "../Document";
import GroupUser from "../GroupUser";
import SearchQuery from "../SearchQuery";
import User from "../User";

describe("Model", () => {
  describe("changeset", () => {
    it("should return attributes changed since last save", async () => {
      const team = await buildTeam({
        name: "Test Team",
      });
      team.name = "New Name";
      expect(Object.keys(team.changeset.attributes).length).toEqual(1);
      expect(Object.keys(team.changeset.previous).length).toEqual(1);
      expect(team.changeset.attributes.name).toEqual("New Name");
      expect(team.changeset.previous.name).toEqual("Test Team");

      await team.save();
      expect(team.changeset.attributes).toEqual({});
      expect(team.changeset.previous).toEqual({});
    });

    it("should return partial of objects", async () => {
      const team = await buildTeam();
      team.setPreference(TeamPreference.Commenting, CommentingAccess.None);
      expect(team.changeset.attributes.preferences).toEqual({
        commenting: CommentingAccess.None,
      });
      expect(team.changeset.previous.preferences).toEqual({});
    });

    it("should return boolean values", async () => {
      const team = await buildTeam({
        guestSignin: false,
      });
      team.guestSignin = true;
      expect(team.changeset.attributes.guestSignin).toEqual(true);
      expect(team.changeset.previous.guestSignin).toEqual(false);
    });

    it("should return full array if value changed", async () => {
      const collaboratorId = randomUUID();
      const document = await buildDocument();
      const prev = document.collaboratorIds;

      document.collaboratorIds = [...document.collaboratorIds, collaboratorId];
      expect(document.changeset.attributes.collaboratorIds).toEqual(
        document.collaboratorIds
      );
      expect(document.changeset.previous.collaboratorIds).toEqual(prev);
    });
  });

  describe("fill", () => {
    it("should skip undefined values", async () => {
      const team = await buildTeam({ name: "Test Team", guestSignin: true });
      team.fill({ name: undefined, guestSignin: false });

      expect(team.name).toEqual("Test Team");
      expect(team.guestSignin).toEqual(false);
      expect(team.changed()).toEqual(["guestSignin"]);
    });

    it("should set null values", async () => {
      const team = await buildTeam({ avatarUrl: "https://example.com/a.png" });
      team.fill({ avatarUrl: null });

      expect(team.avatarUrl).toBeNull();
    });
  });

  describe("updateWithCtx", () => {
    it("should not clear attributes with undefined values", async () => {
      const team = await buildTeam({ name: "Test Team" });
      const user = await buildUser({ teamId: team.id });
      await team.updateWithCtx(createContext({ user }), {
        name: undefined,
        guestSignin: false,
      });
      await team.reload();

      expect(team.name).toEqual("Test Team");
      expect(team.guestSignin).toEqual(false);
    });
  });

  describe("findOrCreateWithCtx", () => {
    it("should return the existing row when another request creates it first", async () => {
      const user = await buildUser();
      const group = await buildGroup({ teamId: user.teamId });
      const existing = await buildGroupUser({
        groupId: group.id,
        userId: user.id,
        teamId: user.teamId,
      });

      // Simulate the race: the first lookup misses the row created concurrently.
      vi.spyOn(GroupUser, "findOne").mockResolvedValueOnce(null);

      const [groupUser, created] = await sequelize.transaction(
        async (transaction) =>
          GroupUser.findOrCreateWithCtx(createContext({ user, transaction }), {
            where: { groupId: group.id, userId: user.id },
            defaults: { createdById: user.id },
          })
      );

      expect(created).toBe(false);
      expect(groupUser.groupId).toEqual(existing.groupId);
      expect(groupUser.userId).toEqual(existing.userId);
    });

    it("should return an existing unpublished document when unscoped", async () => {
      const user = await buildUser();
      const existing = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        publishedAt: null,
      });

      const [document, created] = await sequelize.transaction(
        async (transaction) =>
          Document.unscoped().findOrCreateWithCtx(
            createContext({ user, transaction }),
            {
              where: { id: existing.id },
              defaults: {
                title: "Duplicate",
                teamId: user.teamId,
                collectionId: existing.collectionId,
                createdById: user.id,
                lastModifiedById: user.id,
              },
            }
          )
      );

      expect(created).toBe(false);
      expect(document.id).toEqual(existing.id);
    });
  });

  describe("batch load", () => {
    it("should return data in batches", async () => {
      const team = await buildTeam();
      await User.bulkCreate(
        [...Array(105)].map(() => ({
          email: faker.internet.email().toLowerCase(),
          name: faker.person.fullName(),
          teamId: team.id,
        }))
      );

      const usersBatch: User[][] = [];

      await User.findAllInBatches<User>(
        { where: { teamId: team.id }, batchLimit: 100 },
        async (foundUsers) => void usersBatch.push(foundUsers)
      );

      expect(usersBatch.length).toEqual(2);
      expect(usersBatch[0].length).toEqual(100);
      expect(usersBatch[1].length).toEqual(5);
    });

    it("should return data in batches with total limit", async () => {
      const team = await buildTeam();
      await User.bulkCreate(
        [...Array(10)].map(() => ({
          email: faker.internet.email().toLowerCase(),
          name: faker.person.fullName(),
          teamId: team.id,
        }))
      );

      const usersBatch: User[][] = [];

      await User.findAllInBatches<User>(
        { where: { teamId: team.id }, batchLimit: 2, totalLimit: 4 },
        async (foundUsers) => void usersBatch.push(foundUsers)
      );

      expect(usersBatch.length).toEqual(2);
      expect(usersBatch[0].length).toEqual(2);
      expect(usersBatch[1].length).toEqual(2);
    });

    it("should not skip records when the callback deletes them", async () => {
      const team = await buildTeam();
      await Promise.all(
        [...Array(5)].map(() => buildSearchQuery({ teamId: team.id }))
      );

      const total = await SearchQuery.findAllInBatches<SearchQuery>(
        {
          attributes: ["id"],
          where: { teamId: team.id },
          order: [["createdAt", "ASC"]],
          batchLimit: 2,
        },
        async (searchQueries) => {
          await SearchQuery.destroy({
            where: { id: searchQueries.map((searchQuery) => searchQuery.id) },
          });
        }
      );

      expect(total).toEqual(5);
      expect(await SearchQuery.count({ where: { teamId: team.id } })).toEqual(
        0
      );
    });

    it("should not skip or repeat records when ordering by a non-unique column", async () => {
      const team = await buildTeam();
      await User.bulkCreate(
        [...Array(10)].map(() => ({
          email: faker.internet.email().toLowerCase(),
          name: faker.person.fullName(),
          teamId: team.id,
        }))
      );

      const seen: string[] = [];

      await User.findAllInBatches<User>(
        {
          attributes: ["id"],
          where: { teamId: team.id },
          order: [["createdAt", "ASC"]],
          batchLimit: 3,
        },
        async (foundUsers) => {
          seen.push(...foundUsers.map((user) => user.id));
        }
      );

      expect(seen.length).toEqual(10);
      expect(new Set(seen).size).toEqual(10);
    });
  });
});
