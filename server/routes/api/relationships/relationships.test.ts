import { CollectionPermission } from "@shared/types";
import type { Document, Relationship, User } from "@server/models";
import { RelationshipType } from "@server/models/Relationship";
import {
  buildAdmin,
  buildCollection,
  buildDocument,
  buildDraftDocument,
  buildRelationship,
  buildUser,
} from "@server/test/factories";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

describe("#relationships.info", () => {
  let admin: User;
  let user: User;
  let anotherUser: User;
  let document: Document;
  let reverseDocument: Document;
  let relationship: Relationship;

  beforeEach(async () => {
    admin = await buildAdmin();
    [user, anotherUser] = await Promise.all([
      buildUser({ teamId: admin.teamId }),
      buildUser(),
    ]);

    document = await buildDocument({
      createdById: admin.id,
      teamId: admin.teamId,
    });

    reverseDocument = await buildDocument({
      createdById: admin.id,
      teamId: admin.teamId,
    });

    relationship = await buildRelationship({
      userId: admin.id,
      documentId: document.id,
      reverseDocumentId: reverseDocument.id,
      type: RelationshipType.Backlink,
    });
  });

  it("should fail with status 401 unauthorized when user token is missing", async () => {
    const res = await server.post("/api/relationships.info", {
      body: {
        id: relationship.id,
      },
    });
    expect(res.status).toEqual(401);
  });

  it("should fail with status 400 bad request when id is not supplied", async () => {
    const res = await server.post("/api/relationships.info", user);
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toEqual(
      "id: Invalid input: expected string, received undefined"
    );
  });

  it("should fail with status 400 bad request when id is not a valid UUID", async () => {
    const res = await server.post("/api/relationships.info", user, {
      body: {
        id: "invalid-uuid",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toEqual("id: Invalid UUID");
  });

  it("should fail with status 404 not found when relationship does not exist", async () => {
    const res = await server.post("/api/relationships.info", admin, {
      body: {
        id: "550e8400-e29b-41d4-a716-446655440000",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(404);
    expect(body.message).toEqual("Resource not found");
  });

  it("should fail with status 403 forbidden when user cannot read the document", async () => {
    const res = await server.post("/api/relationships.info", anotherUser, {
      body: {
        id: relationship.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(403);
    expect(body.message).toEqual("Authorization error");
  });

  it("should succeed with status 200 ok when user can read the document", async () => {
    const res = await server.post("/api/relationships.info", admin, {
      body: {
        id: relationship.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toBeTruthy();
    expect(body.data.relationship).toBeTruthy();
    expect(body.data.relationship.id).toEqual(relationship.id);
    expect(body.data.relationship.documentId).toEqual(document.id);
    expect(body.data.relationship.reverseDocumentId).toEqual(
      reverseDocument.id
    );
    expect(body.data.relationship.type).toEqual(RelationshipType.Backlink);
    expect(body.data.documents).toBeTruthy();
    expect(body.data.documents).toHaveLength(2);
    expect(body.policies).toBeTruthy();
  });

  it("should succeed with status 200 ok when user can read document but not reverse document", async () => {
    // Create a relationship where user can read main document but not reverse document
    const userDocument = await buildDocument({
      createdById: user.id,
      teamId: user.teamId,
    });

    const adminDocument = await buildDocument({
      createdById: admin.id,
      teamId: admin.teamId,
    });

    const userRelationship = await buildRelationship({
      userId: user.id,
      documentId: userDocument.id,
      reverseDocumentId: adminDocument.id,
    });

    const res = await server.post("/api/relationships.info", user, {
      body: {
        id: userRelationship.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toBeTruthy();
    expect(body.data.relationship).toBeTruthy();
    expect(body.data.documents).toHaveLength(2);
    // User can read their own document but admin document should also be included
    const documentIds = body.data.documents.map(
      (doc: { id: string }) => doc.id
    );
    expect(documentIds).toContain(userDocument.id);
  });

  it("should include both documents when user can read both", async () => {
    // Make user team member so they can read both documents
    const teamUser = await buildUser({ teamId: admin.teamId });

    const res = await server.post("/api/relationships.info", teamUser, {
      body: {
        id: relationship.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.documents).toHaveLength(2);
    const documentIds = body.data.documents.map(
      (doc: { id: string }) => doc.id
    );
    expect(documentIds).toContain(document.id);
    expect(documentIds).toContain(reverseDocument.id);
  });
});

describe("#relationships.list", () => {
  let admin: User;
  let user: User;
  let anotherUser: User; // oxlint-disable-line @typescript-eslint/no-unused-vars
  let relationships: Relationship[]; // oxlint-disable-line @typescript-eslint/no-unused-vars
  let documents: Document[];

  beforeEach(async () => {
    admin = await buildAdmin();
    [user, anotherUser] = await Promise.all([
      buildUser({ teamId: admin.teamId }),
      buildUser(),
    ]);

    documents = await Promise.all([
      buildDocument({
        createdById: admin.id,
        teamId: admin.teamId,
      }),
      buildDocument({
        createdById: admin.id,
        teamId: admin.teamId,
      }),
      buildDocument({
        createdById: admin.id,
        teamId: admin.teamId,
      }),
    ]);

    relationships = [
      await buildRelationship({
        userId: admin.id,
        documentId: documents[0].id,
        reverseDocumentId: documents[1].id,
        type: RelationshipType.Backlink,
      }),
      await buildRelationship({
        userId: admin.id,
        documentId: documents[1].id,
        reverseDocumentId: documents[2].id,
        type: RelationshipType.Similar,
      }),
      await buildRelationship({
        userId: admin.id,
        documentId: documents[2].id,
        reverseDocumentId: documents[0].id,
        type: RelationshipType.Backlink,
      }),
    ];
  });

  it("should fail with status 401 unauthorized when user token is missing", async () => {
    const res = await server.post("/api/relationships.list", {
      body: {},
    });
    const body = await res.json();
    expect(res.status).toEqual(401);
    expect(body.message).toEqual("Authentication required");
  });

  it("should not return another user's draft", async () => {
    const draft = await buildDraftDocument({
      userId: admin.id,
      teamId: admin.teamId,
      collectionId: documents[0].collectionId,
    });
    await buildRelationship({
      userId: admin.id,
      documentId: documents[0].id,
      reverseDocumentId: draft.id,
      type: RelationshipType.Backlink,
    });

    const res = await server.post("/api/relationships.list", user, {
      body: { documentId: documents[0].id },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.documents.map((d: { id: string }) => d.id)).not.toContain(
      draft.id
    );
  });

  it("should fail with status 400 bad request when no anchor document is supplied", async () => {
    const res = await server.post("/api/relationships.list", admin);
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toContain(
      "One of documentId or reverseDocumentId is required"
    );
  });

  it("should fail with status 400 bad request when both anchor documents are supplied", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        documentId: documents[0].id,
        reverseDocumentId: documents[1].id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toContain(
      "One of documentId or reverseDocumentId is required"
    );
  });

  it("should succeed with status 200 ok returning relationships filtered by type", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        documentId: documents[0].id,
        type: RelationshipType.Backlink,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toBeTruthy();
    expect(body.data.relationships).toBeTruthy();

    // All returned relationships should be backlinks
    body.data.relationships.forEach((rel: { type: RelationshipType }) => {
      expect(rel.type).toEqual(RelationshipType.Backlink);
    });
  });

  it("should succeed with status 200 ok returning relationships filtered by documentId", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        documentId: documents[0].id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toBeTruthy();
    expect(body.data.relationships).toBeTruthy();

    // All returned relationships should have the specified documentId
    body.data.relationships.forEach((rel: { documentId: string }) => {
      expect(rel.documentId).toEqual(documents[0].id);
    });
  });

  it("should succeed with status 200 ok returning relationships filtered by reverseDocumentId", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        reverseDocumentId: documents[1].id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toBeTruthy();
    expect(body.data.relationships).toBeTruthy();

    // All returned relationships should have the specified reverseDocumentId
    body.data.relationships.forEach((rel: { reverseDocumentId: string }) => {
      expect(rel.reverseDocumentId).toEqual(documents[1].id);
    });
  });

  it("should succeed with status 200 ok returning relationships with multiple filters", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        type: RelationshipType.Backlink,
        documentId: documents[0].id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data).toBeTruthy();
    expect(body.data.relationships).toBeTruthy();

    // All returned relationships should match both filters
    body.data.relationships.forEach(
      (rel: { type: RelationshipType; documentId: string }) => {
        expect(rel.type).toEqual(RelationshipType.Backlink);
        expect(rel.documentId).toEqual(documents[0].id);
      }
    );
  });

  it("should fail with status 400 bad request when documentId is invalid", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        documentId: "invalid-id",
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should fail with status 400 bad request when reverseDocumentId is invalid", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        reverseDocumentId: "invalid-id",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.message).toContain("uuid or url slug");
  });

  it("should respect pagination", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        documentId: documents[1].id,
        limit: 1,
        offset: 0,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.relationships).toHaveLength(1);
    expect(body.pagination).toBeTruthy();
    expect(body.pagination.limit).toEqual(1);
    expect(body.pagination.offset).toEqual(0);
  });

  it("should fail with status 404 not found when the anchor document does not exist", async () => {
    const res = await server.post("/api/relationships.list", admin, {
      body: {
        documentId: "550e8400-e29b-41d4-a716-446655440000",
      },
    });
    expect(res.status).toEqual(404);
  });

  it("should fail with status 403 forbidden when user cannot read the anchor document", async () => {
    const cannotAccessCollection = await buildCollection({
      teamId: user.teamId,
      permission: null,
    });
    const cannotAccessDocument = await buildDocument({
      collectionId: cannotAccessCollection.id,
      teamId: user.teamId,
    });

    const res = await server.post("/api/relationships.list", user, {
      body: {
        documentId: cannotAccessDocument.id,
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should only return documents that the user can read", async () => {
    // Create a relationship where user can only read some documents

    const cannotAccessCollection = await buildCollection({
      teamId: user.teamId,
      permission: null,
    });
    const collection = await buildCollection({
      teamId: user.teamId,
      permission: CollectionPermission.Read,
    });
    const userDocument = await buildDocument({
      collectionId: collection.id,
      teamId: user.teamId,
    });
    const cannotAccessDocument = await buildDocument({
      collectionId: cannotAccessCollection.id,
      teamId: admin.teamId,
    });

    await buildRelationship({
      userId: user.id,
      documentId: userDocument.id,
      reverseDocumentId: cannotAccessDocument.id,
    });

    const res = await server.post("/api/relationships.list", user, {
      body: {
        documentId: userDocument.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);

    expect(body.data.relationships).toHaveLength(0);
    expect(body.data.documents).toHaveLength(0);
  });

  it("should not disclose documents that the user cannot read when anchored on reverseDocumentId", async () => {
    const cannotAccessCollection = await buildCollection({
      teamId: user.teamId,
      permission: null,
    });
    const collection = await buildCollection({
      teamId: user.teamId,
      permission: CollectionPermission.Read,
    });
    const userDocument = await buildDocument({
      collectionId: collection.id,
      teamId: user.teamId,
    });
    const cannotAccessDocument = await buildDocument({
      collectionId: cannotAccessCollection.id,
      teamId: user.teamId,
    });

    await buildRelationship({
      userId: user.id,
      documentId: cannotAccessDocument.id,
      reverseDocumentId: userDocument.id,
    });

    const res = await server.post("/api/relationships.list", user, {
      body: {
        reverseDocumentId: userDocument.id,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.data.relationships).toHaveLength(0);
    expect(body.data.documents).toHaveLength(0);
  });
});
