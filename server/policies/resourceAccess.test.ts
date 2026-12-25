import { randomUUID } from "node:crypto";
import {
  CollectionPermission,
  DocumentPermission,
  UserRole,
} from "@shared/types";
import {
  Collection,
  Document,
  Notification,
  Share,
  Team,
  User,
  UserMembership,
} from "@server/models";
import { ResourceAccess } from "@server/models/helpers/ResourceAccess";
import { can, serialize } from "./index";

describe("resource access", () => {
  const teamId = randomUUID();

  const buildActor = (access?: {
    collectionIds?: string[];
    documentIds?: string[];
  }) => {
    const user = User.build({ id: randomUUID(), teamId, role: UserRole.Admin });
    user.team = Team.build({ id: teamId, name: "Team", sharing: true });
    if (access) {
      user.resourceAccess = new ResourceAccess(
        access.collectionIds ?? [],
        access.documentIds ?? []
      );
    }
    return user;
  };

  const collection = Collection.build({
    id: randomUUID(),
    teamId,
    name: "Collection",
    permission: CollectionPermission.ReadWrite,
    sharing: true,
  });
  collection.memberships = [];
  collection.groupMemberships = [];

  const buildDocument = (attributes: Partial<Document> = {}) => {
    const document = Document.build({
      id: randomUUID(),
      teamId,
      collectionId: collection.id,
      publishedAt: new Date(),
      title: "Document",
      ...attributes,
    });
    document.collection = collection;
    document.memberships = [];
    document.groupMemberships = [];
    return document;
  };

  it("should not restrict a user without resource access", () => {
    const actor = buildActor();
    expect(can(actor, "read", buildDocument())).toBeTruthy();
    expect(can(actor, "read", collection)).toBeTruthy();
    expect(can(actor, "createCollection", actor.team)).toBeTruthy();
  });

  it("should allow a granted collection and its documents", () => {
    const actor = buildActor({ collectionIds: [collection.id] });
    expect(can(actor, "read", collection)).toBeTruthy();
    expect(can(actor, "createDocument", collection)).toBeTruthy();
    expect(can(actor, "update", buildDocument())).toBeTruthy();
  });

  it("should allow a granted document but not its collection", () => {
    const document = buildDocument();
    const actor = buildActor({ documentIds: [document.id] });
    expect(can(actor, "read", document)).toBeTruthy();
    expect(can(actor, "update", document)).toBeTruthy();
    expect(can(actor, "createChildDocument", document)).toBeTruthy();
    expect(can(actor, "read", collection)).toBe(false);
    expect(can(actor, "readDocument", collection)).toBe(false);
    expect(can(actor, "createDocument", collection)).toBe(false);
  });

  it("should allow a document created under a granted document", () => {
    const parent = buildDocument();
    const actor = buildActor({ documentIds: [parent.id] });
    const child = buildDocument({ parentDocumentId: parent.id });
    expect(can(actor, "read", child)).toBeTruthy();
  });

  it("should deny every ability on a document that is not granted", () => {
    const actor = buildActor({ documentIds: [randomUUID()] });
    const document = buildDocument();
    document.memberships = [
      UserMembership.build({
        id: randomUUID(),
        userId: actor.id,
        permission: DocumentPermission.Admin,
      }),
    ];
    const abilities = Object.values(serialize(actor, document));
    expect(abilities.length).toBeGreaterThan(0);
    expect(abilities.every((ability) => ability === false)).toBe(true);
  });

  it("should deny everything when nothing is granted", () => {
    const actor = buildActor({});
    expect(can(actor, "read", collection)).toBe(false);
    expect(can(actor, "read", buildDocument())).toBe(false);
  });

  it("should not widen the permissions of the user", () => {
    const privateCollection = Collection.build({
      id: randomUUID(),
      teamId,
      name: "Private",
      permission: null,
    });
    privateCollection.memberships = [];
    privateCollection.groupMemberships = [];
    const actor = buildActor({ collectionIds: [privateCollection.id] });
    expect(can(actor, "readDocument", privateCollection)).toBe(false);
  });

  it("should deny team abilities that reach outside of the grant", () => {
    const actor = buildActor({ collectionIds: [collection.id] });
    for (const action of [
      "createApiKey",
      "createCollection",
      "createDocument",
      "createExport",
      "createImport",
      "createIntegration",
      "createWebhookSubscription",
      "inviteUser",
      "update",
    ]) {
      expect(can(actor, action, actor.team)).toBe(false);
    }
    expect(can(actor, "listUsers", actor.team)).toBeTruthy();
    expect(can(actor, "createAttachment", actor.team)).toBeTruthy();
  });

  it("should limit shares and notifications to granted content", () => {
    const document = buildDocument();
    const actor = buildActor({ documentIds: [document.id] });
    const buildShare = (documentId: string) =>
      Share.build({ id: randomUUID(), teamId, documentId, userId: actor.id });
    const buildNotification = (documentId?: string) =>
      Notification.build({
        id: randomUUID(),
        teamId,
        userId: actor.id,
        documentId,
      });

    expect(can(actor, "revoke", buildShare(document.id))).toBeTruthy();
    expect(can(actor, "revoke", buildShare(randomUUID()))).toBe(false);
    expect(can(actor, "read", buildNotification(document.id))).toBeTruthy();
    expect(can(actor, "read", buildNotification())).toBeTruthy();
    expect(can(actor, "read", buildNotification(randomUUID()))).toBe(false);
  });

  it("should only allow reviewed API methods", () => {
    for (const path of [
      "/api/documents.info",
      "/api/documents.search?query=a",
      "/api/collections.list",
      "/api/users.list",
    ]) {
      expect(ResourceAccess.canAccessPath(path)).toBe(true);
    }
    for (const path of [
      "/api/apiKeys.create",
      "/api/webhookSubscriptions.create",
      "/api/fileOperations.redirect?id=1",
      "/api/integrations.create",
      "/api/imports.create",
      "/api/users.invite",
      "/api/searches.list",
      "/api/unknown.list",
      "/api/",
    ]) {
      expect(ResourceAccess.canAccessPath(path)).toBe(false);
    }
  });
});
