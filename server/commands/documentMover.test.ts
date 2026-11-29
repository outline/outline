import { DocumentPermission } from "@shared/types";
import { Collection, Event, UserMembership } from "@server/models";
import Pin from "@server/models/Pin";
import {
  buildDocument,
  buildDraftDocument,
  buildCollection,
  buildPersonalCollection,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import documentMover from "./documentMover";
import { withContext } from "@server/test/support";

describe("documentMover", () => {
  it("should move within a collection", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const response = await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: collection.id,
      })
    );
    expect(response.collections.length).toEqual(1);
    expect(response.documents.length).toEqual(1);
  });

  it("should succeed when not in source collection documentStructure", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const newDocument = await buildDocument({
      parentDocumentId: document.id,
      collectionId: collection.id,
      teamId: collection.teamId,
      userId: collection.createdById,
      title: "Child document",
      text: "content",
    });
    const response = await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: collection.id,
        parentDocumentId: undefined,
        index: 0,
      })
    );
    expect(response.collections[0].documentStructure![0].children[0].id).toBe(
      newDocument.id
    );
    expect(response.collections.length).toEqual(1);
    expect(response.documents.length).toEqual(1);
    expect(response.documents[0].collection?.id).toEqual(collection.id);
    expect(response.documents[0].updatedBy.id).toEqual(user.id);
  });

  it("should move with children", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const newDocument = await buildDocument({
      parentDocumentId: document.id,
      collectionId: collection.id,
      teamId: collection.teamId,
      userId: collection.createdById,
      title: "Child document",
      text: "content",
    });
    await collection.addDocumentToStructure(newDocument);
    const response = await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: collection.id,
        parentDocumentId: undefined,
        index: 0,
      })
    );
    expect(response.collections[0].documentStructure![0].children[0].id).toBe(
      newDocument.id
    );
    expect(response.collections.length).toEqual(1);
    expect(response.documents.length).toEqual(1);
    expect(response.documents[0].collection?.id).toEqual(collection.id);
    expect(response.documents[0].updatedBy.id).toEqual(user.id);
  });

  it("should move with children to another collection", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const newCollection = await buildCollection({
      teamId: collection.teamId,
    });
    const newDocument = await buildDocument({
      parentDocumentId: document.id,
      collectionId: collection.id,
      teamId: collection.teamId,
      userId: collection.createdById,
      title: "Child document",
      text: "content",
    });
    await collection.addDocumentToStructure(newDocument);
    const response = await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: newCollection.id,
        parentDocumentId: undefined,
        index: 0,
      })
    );
    // check document ids where updated
    await newDocument.reload();
    expect(newDocument.collectionId).toBe(newCollection.id);

    // check collection structure updated
    expect(response.collections[0].id).toBe(collection.id);
    expect(response.collections[1].id).toBe(newCollection.id);
    expect(response.collections[1].documentStructure![0].children[0].id).toBe(
      newDocument.id
    );
    expect(response.collections.length).toEqual(2);
    expect(response.documents.length).toEqual(2);

    expect(response.documents[0].collection?.id).toEqual(newCollection.id);
    expect(response.documents[0].updatedBy.id).toEqual(user.id);
    expect(response.documents[1].collection?.id).toEqual(newCollection.id);
    expect(response.documents[1].updatedBy.id).toEqual(user.id);
  });

  it("should not return restricted children the user cannot read", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({ teamId: team.id });
    const newCollection = await buildCollection({ teamId: team.id });
    const document = await buildDocument({
      collectionId: collection.id,
      teamId: team.id,
    });
    const child = await buildDocument({
      parentDocumentId: document.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const restricted = await buildDocument({
      parentDocumentId: document.id,
      collectionId: collection.id,
      teamId: team.id,
      isPrivate: true,
    });

    const response = await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: newCollection.id,
      })
    );

    expect(response.documents.map((d) => d.id).sort()).toEqual(
      [document.id, child.id].sort()
    );
    await restricted.reload();
    expect(restricted.collectionId).toBe(newCollection.id);
  });

  it("should remove associated collection pin if moved to another collection", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const newCollection = await buildCollection({
      teamId: collection.teamId,
    });
    await Pin.create({
      createdById: user.id,
      collectionId: collection.id,
      documentId: document.id,
      teamId: collection.teamId,
    });

    const response = await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: newCollection.id,
        parentDocumentId: undefined,
        index: 0,
      })
    );

    const pinCount = await Pin.count({
      where: {
        teamId: collection.teamId,
      },
    });
    expect(pinCount).toBe(0);

    // check collection structure updated
    expect(response.collections[0].id).toBe(collection.id);
    expect(response.collections[1].id).toBe(newCollection.id);
    expect(response.collections.length).toEqual(2);
    expect(response.documents.length).toEqual(1);

    expect(response.documents[0].collection?.id).toEqual(newCollection.id);
    expect(response.documents[0].updatedBy.id).toEqual(user.id);
  });

  it("should remove collection pins of child documents if moved to another collection", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const child = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      parentDocumentId: document.id,
      teamId: team.id,
    });
    const newCollection = await buildCollection({
      teamId: team.id,
    });
    await Pin.create({
      createdById: user.id,
      collectionId: collection.id,
      documentId: child.id,
      teamId: team.id,
    });
    const homePin = await Pin.create({
      createdById: user.id,
      collectionId: null,
      documentId: child.id,
      teamId: team.id,
    });

    await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: newCollection.id,
        parentDocumentId: undefined,
        index: 0,
      })
    );

    const pins = await Pin.findAll({ where: { teamId: team.id } });
    expect(pins.map((pin) => pin.id)).toEqual([homePin.id]);
  });

  it("should remove all pins if moved to a personal collection", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const child = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      parentDocumentId: document.id,
      teamId: team.id,
    });
    const personal = await buildPersonalCollection(user);
    for (const documentId of [document.id, child.id]) {
      await Pin.create({
        createdById: user.id,
        collectionId: null,
        documentId,
        teamId: team.id,
      });
    }

    await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: personal.id,
        parentDocumentId: undefined,
        index: 0,
      })
    );

    expect(await Pin.count({ where: { teamId: team.id } })).toBe(0);
  });

  it("should publish a draft moved to a personal collection", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDraftDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const personal = await buildPersonalCollection(user);
    const existing = await buildDocument({
      userId: user.id,
      collectionId: personal.id,
      teamId: team.id,
    });

    await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: personal.id,
      })
    );

    await document.reload();
    expect(document.collectionId).toEqual(personal.id);
    expect(document.publishedAt).toBeTruthy();

    const reloaded = await Collection.findByPk(personal.id, {
      includeDocumentStructure: true,
    });
    expect(reloaded?.documentStructure?.map((node) => node.id)).toEqual([
      existing.id,
      document.id,
    ]);
  });

  it("should detach document from collection and move it to drafts", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });

    const response = await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: null,
        index: 0,
      })
    );

    expect(response.collections[0].id).toBe(collection.id);
    expect(response.collections.length).toEqual(1);
    expect(response.documents.length).toEqual(1);

    expect(response.documents[0].collection).toBeNull();
    expect(response.documents[0].updatedBy.id).toEqual(user.id);
    expect(response.documents[0].publishedAt).toBeNull();
  });

  it("should inherit the restriction root when moving into a restricted parent", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const parent = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    parent.isPrivate = true;
    await parent.save();

    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const child = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
      parentDocumentId: document.id,
    });

    await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: collection.id,
        parentDocumentId: parent.id,
        index: 0,
      })
    );

    expect(document.isPrivate).toBe(true);
    expect(document.restrictionSourceId).toBe(parent.id);

    await child.reload();
    expect(child.isPrivate).toBe(true);
    expect(child.restrictionSourceId).toBe(parent.id);

    const event = await Event.findOne({
      where: { name: "documents.move", documentId: document.id },
    });
    expect(event?.data?.documentIds).toEqual([child.id, document.id]);
  });

  it("should become its own restriction root when moved out of a restricted parent", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const parent = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
      parentDocumentId: parent.id,
    });
    const child = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
      parentDocumentId: document.id,
    });
    parent.isPrivate = true;
    await parent.save();

    await document.reload();
    expect(document.restrictionSourceId).toBe(parent.id);

    await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: collection.id,
        parentDocumentId: undefined,
        index: 0,
      })
    );

    // The document stays restricted but now manages its own restriction
    expect(document.isPrivate).toBe(true);
    expect(document.restrictionSourceId).toBeNull();

    const membership = await UserMembership.findOne({
      where: { userId: user.id, documentId: document.id, sourceId: null },
    });
    expect(membership?.permission).toBe(DocumentPermission.Admin);

    await child.reload();
    expect(child.isPrivate).toBe(true);
    expect(child.restrictionSourceId).toBe(document.id);
  });

  it("should keep its own restriction root when a restricted document moves into a restricted parent", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      userId: user.id,
      teamId: team.id,
    });
    const parent = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    parent.isPrivate = true;
    await parent.save();

    const document = await buildDocument({
      userId: user.id,
      collectionId: collection.id,
      teamId: team.id,
    });
    document.isPrivate = true;
    await document.save();

    await withContext(user, (ctx) =>
      documentMover(ctx, {
        document,
        collectionId: collection.id,
        parentDocumentId: parent.id,
        index: 0,
      })
    );

    expect(document.isPrivate).toBe(true);
    expect(document.restrictionSourceId).toBeNull();
  });
});
