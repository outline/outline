import { randomUUID } from "node:crypto";
import { MentionType } from "@shared/types";
import { Document } from "@server/models";
import presentDocument, { presentDocuments } from "@server/presenters/document";
import {
  buildCollection,
  buildDocument,
  buildUser,
} from "@server/test/factories";
import { withContext } from "@server/test/support";
import { sequelize } from "@server/storage/database";

describe("presentDocument", () => {
  const modelId = randomUUID();
  const actorId = randomUUID();
  const documentId = randomUUID();
  const mention = (type: MentionType, label: string, id: string) => ({
    type: "mention",
    attrs: { id: randomUUID(), type, label, modelId: id, actorId },
  });
  const content = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          mention(MentionType.User, "Alan Kay", modelId),
          mention(MentionType.Document, "Roadmap", documentId),
        ],
      },
    ],
  };

  it("should only include the name of mentioned users when public", async () => {
    const document = await buildDocument({ content });

    const result = await presentDocument(undefined, document, {
      isPublic: true,
      shareId: "share-id",
      includeText: true,
    });

    const json = JSON.stringify(result);
    expect(json).not.toContain(modelId);
    expect(json).not.toContain(actorId);
    expect(JSON.stringify(result.data)).toContain("Alan Kay");
    expect(JSON.stringify(result.data)).toContain(documentId);
    expect(result.text).toEqual(`@Alan Kay[Roadmap](/doc/${documentId})`);

    await document.reload();
    expect(document.content).toEqual(content);
  });

  it("should not change mentions when not public", async () => {
    const { id } = await buildDocument({ content });
    const document = await Document.unsafeFindByPk(id, { rejectOnEmpty: true });

    const result = await presentDocument(undefined, document, {
      includeText: true,
    });

    expect(result.data).toEqual(content);
    expect(result.text).toContain(`/user/${modelId})`);
  });
});

describe("presentDocuments", () => {
  describe("deletedBy", () => {
    it("should resolve the deleting user in a single query", async () => {
      const user = await buildUser();
      const collection = await buildCollection({ teamId: user.teamId });

      for (let i = 0; i < 3; i++) {
        const document = await buildDocument({
          teamId: user.teamId,
          collectionId: collection.id,
        });
        await withContext(user, (ctx) => document.destroyWithCtx(ctx));
      }

      const documents = await Document.scope("withDrafts").findAll({
        where: { collectionId: collection.id },
        paranoid: false,
      });
      expect(documents.length).toEqual(3);

      const queries: string[] = [];
      const query = sequelize.query.bind(sequelize);
      const spy = vi
        .spyOn(sequelize, "query")
        .mockImplementation((sql, options) => {
          queries.push(typeof sql === "string" ? sql : sql.query);
          return query(sql, options);
        });

      try {
        await presentDocuments(undefined, documents);
      } finally {
        spy.mockRestore();
      }

      expect(documents.every((doc) => doc.deletedBy?.id === user.id)).toBe(
        true
      );

      expect(queries.filter((sql) => /FROM "users"/.test(sql)).length).toEqual(
        1
      );
    });

    it("should not overwrite an already loaded deleting user", async () => {
      const userA = await buildUser();
      const userB = await buildUser({ teamId: userA.teamId });
      const collection = await buildCollection({ teamId: userA.teamId });

      const documentA = await buildDocument({
        teamId: userA.teamId,
        collectionId: collection.id,
      });
      const documentB = await buildDocument({
        teamId: userA.teamId,
        collectionId: collection.id,
      });
      await withContext(userA, (ctx) => documentA.destroyWithCtx(ctx));
      await withContext(userB, (ctx) => documentB.destroyWithCtx(ctx));

      // One document arrives with the association loaded, the other without.
      const loaded = await Document.scope("withDrafts").findOne({
        where: { id: documentA.id },
        include: [{ association: "deletedBy", paranoid: false }],
        paranoid: false,
        rejectOnEmpty: true,
      });
      const unloaded = await Document.scope("withDrafts").findOne({
        where: { id: documentB.id },
        paranoid: false,
        rejectOnEmpty: true,
      });

      await presentDocuments(undefined, [loaded, unloaded]);

      expect(loaded.deletedBy?.id).toEqual(userA.id);
      expect(unloaded.deletedBy?.id).toEqual(userB.id);
    });
  });
});
