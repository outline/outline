import { randomUUID } from "node:crypto";
import {
  DocumentPermission,
  MentionType,
  NavigationNodeType,
} from "@shared/types";
import { createContext } from "@server/context";
import env from "@server/env";
import { Comment, Document, Event, UserMembership } from "@server/models";
import { sequelize } from "@server/storage/database";
import {
  buildCollection,
  buildComment,
  buildDocument,
  buildDraftDocument,
  buildUser,
} from "@server/test/factories";
import { withContext } from "@server/test/support";
import { generateUrlId } from "@server/utils/url";
import documentDuplicator from "./documentDuplicator";

describe("documentDuplicator", () => {
  it("should duplicate existing document", async () => {
    const user = await buildUser();
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection: original.collection,
      })
    );

    expect(response).toHaveLength(1);
    expect(response[0].title).toEqual(original.title);
    expect(response[0].text).toEqual(original.text);
    expect(response[0].icon).toEqual(original.icon);
    expect(response[0].color).toEqual(original.color);
    expect(response[0].publishedAt).toBeInstanceOf(Date);
  });

  it("should duplicate document with title override", async () => {
    const user = await buildUser();
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      icon: "👋",
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection: original.collection,
        title: "New title",
      })
    );

    expect(response).toHaveLength(1);
    expect(response[0].title).toEqual("New title");
    expect(response[0].text).toEqual(original.text);
    expect(response[0].icon).toEqual(original.icon);
    expect(response[0].color).toEqual(original.color);
    expect(response[0].publishedAt).toBeInstanceOf(Date);
  });

  it("should duplicate child documents, in the correct order with recursive=true", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });

    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      icon: "👋",
      title: "doc 1",
      collectionId: collection.id,
    });

    const child1 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      parentDocumentId: original.id,
      title: "doc 1.1",
    });

    const child2 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      parentDocumentId: original.id,
      title: "doc 1.2",
    });

    const child3 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      parentDocumentId: original.id,
      title: "doc 1.3",
    });

    await collection.addDocumentToStructure(original);
    await collection.addDocumentToStructure(child1);
    await collection.addDocumentToStructure(child2);
    await collection.addDocumentToStructure(child3);

    await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        title: "duplicate",
        document: original,
        collection: original.collection,
        recursive: true,
      })
    );

    await collection.reload();
    const duplicate = collection.documentStructure![0];
    const childTitles = duplicate.children!.map((child) => child.title);

    expect(duplicate.title).toEqual("duplicate");
    expect(childTitles.length).toBe(3);
    expect(childTitles[0]).toBe(child1.title);
    expect(childTitles[1]).toBe(child2.title);
    expect(childTitles[2]).toBe(child3.title);
  });

  it("should copy links below the duplicated documents with recursive=true", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      sort: { field: "index", direction: "asc" },
    });
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
    });
    const child1 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
      title: "doc 1.1",
    });
    const child2 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
      title: "doc 1.2",
    });
    await collection.reload();

    const link = (title: string) => ({
      id: randomUUID(),
      type: NavigationNodeType.Link,
      title,
      url: "https://example.com",
      children: [],
    });
    const linkA = link("link A");
    const linkB = link("link B");
    await collection.addLinkToStructure(linkA, original.id, 1);
    await collection.addLinkToStructure(linkB, original.id, undefined);

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection,
        recursive: true,
      })
    );

    await collection.reload();
    const originalChildren = collection.getDocumentTree(original.id)!.children;
    const duplicateChildren = collection.getDocumentTree(
      response[0].id
    )!.children;

    // The link between the two documents keeps its position.
    expect(originalChildren.map((child) => child.title)).toEqual([
      child2.title,
      "link A",
      child1.title,
      "link B",
    ]);
    expect(duplicateChildren.map((child) => child.title)).toEqual(
      originalChildren.map((child) => child.title)
    );
    expect(duplicateChildren[1].type).toEqual(NavigationNodeType.Link);
    expect(duplicateChildren[1].id).not.toEqual(linkA.id);
    expect(duplicateChildren[3].id).not.toEqual(linkB.id);
    expect(originalChildren[1].id).toEqual(linkA.id);
  });

  it("should only duplicate the actor's own drafts with recursive=true", async () => {
    const user = await buildUser();
    const otherUser = await buildUser({ teamId: user.teamId });
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
    });
    const ownDraft = await buildDraftDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
    });
    const otherDraft = await buildDraftDocument({
      userId: otherUser.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
    });
    const sharedDraft = await buildDraftDocument({
      userId: otherUser.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
    });
    await UserMembership.create({
      createdById: otherUser.id,
      documentId: sharedDraft.id,
      userId: user.id,
      permission: DocumentPermission.Read,
    });

    // Load the root as the API does, so that drafts are not excluded by scope.
    const document = await Document.findByPk(original.id, {
      userId: user.id,
      rejectOnEmpty: true,
    });
    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document,
        collection,
        recursive: true,
      })
    );

    const sourceIds = response.map(
      (doc) => doc.sourceMetadata?.originalDocumentId
    );
    expect(sourceIds).toHaveLength(2);
    expect(sourceIds).toContain(ownDraft.id);
    expect(sourceIds).not.toContain(otherDraft.id);
    expect(sourceIds).not.toContain(sharedDraft.id);
  });

  it("should duplicate existing document as draft", async () => {
    const user = await buildUser();
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection: original.collection,
        publish: false,
      })
    );

    expect(response).toHaveLength(1);
    expect(response[0].title).toEqual(original.title);
    expect(response[0].text).toEqual(original.text);
    expect(response[0].icon).toEqual(original.icon);
    expect(response[0].color).toEqual(original.color);
    expect(response[0].publishedAt).toBeNull();
  });

  it("should set originalDocumentId in sourceMetadata when duplicating", async () => {
    const user = await buildUser();
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      sourceMetadata: { fileName: "test.md", externalId: "ext123" },
    });

    const response = await sequelize.transaction((transaction) =>
      documentDuplicator(createContext({ user, transaction }), {
        document: original,
        collection: original.collection,
      })
    );

    expect(response).toHaveLength(1);
    expect(response[0].sourceMetadata).toEqual({
      fileName: "test.md",
      externalId: "ext123",
      originalDocumentId: original.id,
    });
  });

  it("should set originalDocumentId for child documents when duplicating recursively", async () => {
    const user = await buildUser();
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });

    const childDocument = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      parentDocumentId: original.id,
      collection: original.collection,
      sourceMetadata: { fileName: "child.md" },
    });

    const response = await sequelize.transaction((transaction) =>
      documentDuplicator(createContext({ user, transaction }), {
        document: original,
        collection: original.collection,
        recursive: true,
      })
    );

    expect(response).toHaveLength(2);

    // Check parent document
    const duplicatedParent = response.find((doc) => !doc.parentDocumentId);
    expect(duplicatedParent?.sourceMetadata?.originalDocumentId).toEqual(
      original.id
    );

    // Check child document
    const duplicatedChild = response.find((doc) => doc.parentDocumentId);
    expect(duplicatedChild?.sourceMetadata?.originalDocumentId).toEqual(
      childDocument.id
    );
    expect(duplicatedChild?.sourceMetadata?.fileName).toEqual("child.md");
  });

  it("should remap links between documents in the duplicated tree", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      title: "parent",
    });
    const child2 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
      title: "child 2",
    });
    const child1 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
      title: "child 1",
      text: `See [child 2](${child2.path}) and the [parent](/doc/${original.id}).`,
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection,
        recursive: true,
      })
    );

    const duplicatedParent = response.find(
      (doc) => doc.sourceMetadata?.originalDocumentId === original.id
    );
    const duplicatedChild1 = response.find(
      (doc) => doc.sourceMetadata?.originalDocumentId === child1.id
    );
    const duplicatedChild2 = response.find(
      (doc) => doc.sourceMetadata?.originalDocumentId === child2.id
    );

    expect(duplicatedChild1!.text).toContain(duplicatedChild2!.path);
    expect(duplicatedChild1!.text).toContain(duplicatedParent!.path);
    expect(duplicatedChild1!.text).not.toContain(child2.urlId);
    expect(duplicatedChild1!.text).not.toContain(original.id);
  });

  it("should remap mentions of documents in the duplicated tree", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      title: "parent",
    });
    const child2 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
      title: "child 2",
    });
    const child1 = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      parentDocumentId: original.id,
      title: "child 1",
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "mention",
                attrs: {
                  type: MentionType.Document,
                  modelId: child2.id,
                  label: "child 2",
                  actorId: user.id,
                  id: randomUUID(),
                },
              },
            ],
          },
        ],
      },
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection,
        recursive: true,
      })
    );

    const duplicatedChild1 = response.find(
      (doc) => doc.sourceMetadata?.originalDocumentId === child1.id
    );
    const duplicatedChild2 = response.find(
      (doc) => doc.sourceMetadata?.originalDocumentId === child2.id
    );
    const mention = duplicatedChild1!.content!.content![0].content![0];

    expect(mention.attrs!.modelId).toEqual(duplicatedChild2!.id);
  });

  it("should not remap links to documents outside of the duplicated tree", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const other = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      title: "other",
    });
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      title: "parent",
      text: `See [other](${other.path}) and [elsewhere](https://example.com/doc/${other.urlId}).`,
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection,
        recursive: true,
      })
    );

    expect(response[0].text).toContain(other.path);
    expect(response[0].text).toContain(
      `https://example.com/doc/${other.urlId}`
    );
  });

  it("should remap self links when duplicating a single document", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const urlId = generateUrlId();
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      collectionId: collection.id,
      title: "parent",
      urlId,
      text: [
        `Relative [top](/doc/parent-${urlId}).`,
        `Qualified [top](${env.URL}/doc/parent-${urlId}).`,
        `Plain <${env.URL}/doc/parent-${urlId}>`,
      ].join("\n\n"),
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection,
        title: "parent (copy)",
      })
    );

    expect(response[0].text).toContain(`(${response[0].path})`);
    expect(response[0].text).toContain(`(${env.URL}${response[0].path})`);
    expect(response[0].text).toContain(`<${env.URL}${response[0].path}>`);
    expect(response[0].text).not.toContain(original.urlId);
  });

  describe("comments", () => {
    const setup = async () => {
      const user = await buildUser();
      const original = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
      });
      const thread = await buildComment({
        userId: user.id,
        documentId: original.id,
      });
      const reply = await buildComment({
        userId: user.id,
        documentId: original.id,
        parentCommentId: thread.id,
      });
      const commentMark = (id: string) => ({
        type: "comment",
        attrs: { id, userId: user.id },
      });
      await original.update({
        content: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "text",
                  text: "hello",
                  marks: [commentMark(thread.id), commentMark(randomUUID())],
                },
              ],
            },
          ],
        },
      });
      return { user, original, thread, reply };
    };

    const marksOf = (document: Document) =>
      document.content?.content?.[0].content?.[0].marks ?? [];

    it("should not copy comments or comment marks by default", async () => {
      const { user, original } = await setup();

      const [duplicated] = await withContext(user, (ctx) =>
        documentDuplicator(ctx, {
          document: original,
          collection: original.collection,
        })
      );

      expect(marksOf(duplicated)).toHaveLength(0);
      expect(
        await Comment.count({ where: { documentId: duplicated.id } })
      ).toBe(0);
    });

    it("should copy comments and remap comment marks with comments=true", async () => {
      const { user, original, thread, reply } = await setup();

      const [duplicated] = await withContext(user, (ctx) =>
        documentDuplicator(ctx, {
          document: original,
          collection: original.collection,
          comments: true,
        })
      );

      const copies = await Comment.unscoped().findAll({
        where: { documentId: duplicated.id },
        order: [["createdAt", "ASC"]],
      });
      expect(copies).toHaveLength(2);
      const [threadCopy, replyCopy] = copies;
      expect(threadCopy.id).not.toEqual(thread.id);
      expect(threadCopy.createdById).toEqual(user.id);
      expect(threadCopy.data).toEqual(thread.data);
      expect(threadCopy.createdAt).toEqual(thread.createdAt);
      expect(threadCopy.updatedAt).toEqual(thread.updatedAt);
      expect(replyCopy.parentCommentId).toEqual(threadCopy.id);
      expect(replyCopy.data).toEqual(reply.data);

      // The mark of the copied thread is remapped, the orphaned mark is dropped.
      expect(marksOf(duplicated)).toEqual([
        {
          type: "comment",
          attrs: expect.objectContaining({ id: threadCopy.id }),
        },
      ]);
      expect(await Comment.count({ where: { documentId: original.id } })).toBe(
        2
      );

      const event = await Event.findOne({
        where: { name: "comments.create", modelId: threadCopy.id },
      });
      expect(event?.data).toEqual({ source: "duplicate" });
    });

    it("should copy a reply created before its thread with comments=true", async () => {
      const user = await buildUser();
      const original = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
      });
      const thread = await buildComment({
        userId: user.id,
        documentId: original.id,
      });
      await buildComment({
        userId: user.id,
        documentId: original.id,
        parentCommentId: thread.id,
        createdAt: new Date(thread.createdAt.getTime() - 1000),
      });

      const [duplicated] = await withContext(user, (ctx) =>
        documentDuplicator(ctx, {
          document: original,
          collection: original.collection,
          comments: true,
        })
      );

      const copies = await Comment.unscoped().findAll({
        where: { documentId: duplicated.id },
      });
      const threadCopy = copies.find((comment) => !comment.parentCommentId);
      const replyCopy = copies.find((comment) => comment.parentCommentId);
      expect(replyCopy?.parentCommentId).toEqual(threadCopy?.id);
    });
  });

  it("should copy fullWidth property when duplicating document", async () => {
    const user = await buildUser();
    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      fullWidth: true,
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection: original.collection,
      })
    );

    expect(response).toHaveLength(1);
    expect(response[0].fullWidth).toBe(true);
  });

  it("should copy fullWidth property to child documents when duplicating recursively", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });

    const original = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      fullWidth: true,
      collectionId: collection.id,
    });

    await buildDocument({
      userId: user.id,
      teamId: user.teamId,
      parentDocumentId: original.id,
      fullWidth: true,
      collectionId: collection.id,
    });

    const response = await withContext(user, (ctx) =>
      documentDuplicator(ctx, {
        document: original,
        collection: original.collection,
        recursive: true,
      })
    );

    expect(response).toHaveLength(2);

    // Check parent document
    const duplicatedParent = response.find((doc) => !doc.parentDocumentId);
    expect(duplicatedParent?.fullWidth).toBe(true);

    // Check child document
    const duplicatedChild = response.find((doc) => doc.parentDocumentId);
    expect(duplicatedChild?.fullWidth).toBe(true);
  });
});
