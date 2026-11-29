import { faker } from "@faker-js/faker";
import { addDays, subDays } from "date-fns";
import { DocumentPermission } from "@shared/types";
import { UserMembership } from "@server/models";
import {
  buildCollection,
  buildDocument,
  buildRestrictedDocument,
  buildShare,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { loadPublicShare, loadShareWithParent } from "./shareLoader";

describe("shareLoader", () => {
  describe("collection share", () => {
    it("should not list restricted documents", async () => {
      const user = await buildUser();
      const { document } = await buildRestrictedDocument({
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        userId: user.id,
        teamId: user.teamId,
        collectionId: document.collectionId,
      });

      const result = await loadPublicShare({ id: share.id });
      expect(result.sharedTree?.children).toEqual([]);
    });

    it("should return share with tree and collection when requested with id", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        userId: user.id,
        teamId: user.teamId,
        collectionId: collection.id,
      });

      const result = await loadPublicShare({
        id: share.id,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.collection?.id).toEqual(collection.id);
      expect(result.sharedTree?.id).toEqual(collection.id);
      expect(result.sharedTree?.url).toEqual(collection.path);
      expect(result.sharedTree?.children[0].id).toEqual(document.id);
      expect(result.sharedTree?.children[0].children[0].id).toEqual(
        childDocument.id
      );
      expect(result.document).toBeNull();
    });

    it("should return correct path for root node in sharedTree for domain", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        userId: user.id,
        teamId: user.teamId,
        collectionId: collection.id,
        domain: faker.internet.domainName(),
      });

      const result = await loadPublicShare({
        id: share.id,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.collection?.id).toEqual(collection.id);
      expect(result.sharedTree?.id).toEqual(collection.id);
      expect(result.sharedTree?.url).toEqual("");
    });

    it("should return only share when requested with collectionId", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        userId: user.id,
        teamId: user.teamId,
        collectionId: collection.id,
      });

      const result = await loadShareWithParent({
        collectionId: collection.id,
        user,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.parentShare).toBeNull();
    });

    it("should throw error when the requested collection is not part of the share", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const anotherCollection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        userId: user.id,
        teamId: user.teamId,
        collectionId: collection.id,
      });

      await expect(
        loadPublicShare({ id: share.id, collectionId: anotherCollection.id })
      ).rejects.toThrow();
    });
  });

  describe("document share", () => {
    it("should not list or serve a restricted child", async () => {
      const user = await buildUser();
      const parent = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
      });
      const { document: child } = await buildRestrictedDocument({
        userId: user.id,
        teamId: user.teamId,
        collectionId: parent.collectionId,
        parentDocumentId: parent.id,
      });
      const share = await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: parent.id,
      });

      const result = await loadPublicShare({ id: share.id });
      expect(result.sharedTree?.id).toEqual(parent.id);
      expect(result.sharedTree?.children).toEqual([]);
      await expect(
        loadPublicShare({ id: share.id, documentId: child.id })
      ).rejects.toThrow();
    });

    it("should list and serve the restricted subtree that the creator can read", async () => {
      const { document: root, member } = await buildRestrictedDocument();
      const child = await buildDocument({
        userId: root.createdById,
        teamId: root.teamId,
        collectionId: root.collectionId,
        parentDocumentId: root.id,
      });
      const share = await buildShare({
        includeChildDocuments: true,
        userId: member.id,
        teamId: root.teamId,
        documentId: root.id,
      });

      const result = await loadPublicShare({ id: share.id });
      expect(result.sharedTree?.id).toEqual(root.id);
      expect(result.sharedTree?.children.map((node) => node.id)).toEqual([
        child.id,
      ]);
      const childResult = await loadPublicShare({
        id: share.id,
        documentId: child.id,
      });
      expect(childResult.document?.id).toEqual(child.id);
    });

    it("should return share with tree and document when requested with id", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      const result = await loadPublicShare({
        id: share.id,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.document?.id).toEqual(document.id);
      expect(result.sharedTree?.id).toEqual(document.id);
      expect(result.sharedTree?.children.length).toEqual(1);
      expect(result.sharedTree?.children[0].id).toEqual(childDocument.id);
      expect(result.collection).toBeNull();
    });

    it("should not return share tree when includeChildDocuments is false", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        includeChildDocuments: false,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      const result = await loadPublicShare({
        id: share.id,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.document?.id).toEqual(document.id);
      expect(result.sharedTree).toBeNull();
      expect(result.collection).toBeNull();
    });

    it("should return share and parentShare when requested with documentId", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const [parentShare, share] = await Promise.all([
        buildShare({
          includeChildDocuments: true,
          userId: user.id,
          teamId: user.teamId,
          documentId: document.id,
        }),
        buildShare({
          includeChildDocuments: false,
          userId: user.id,
          teamId: user.teamId,
          documentId: childDocument.id,
        }),
      ]);

      const result = await loadShareWithParent({
        documentId: childDocument.id,
        user,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.parentShare?.id).toEqual(parentShare.id);
    });

    it("should not return parent collection share when user cannot read the collection", async () => {
      const admin = await buildUser();
      const member = await buildUser({ teamId: admin.teamId });
      const collection = await buildCollection({
        permission: null,
        userId: admin.id,
        teamId: admin.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: admin.id,
        teamId: admin.teamId,
      });
      await UserMembership.create({
        userId: member.id,
        documentId: document.id,
        permission: DocumentPermission.Read,
        createdById: admin.id,
      });
      const [, share] = await Promise.all([
        buildShare({
          userId: admin.id,
          teamId: admin.teamId,
          collectionId: collection.id,
        }),
        buildShare({
          userId: admin.id,
          teamId: admin.teamId,
          documentId: document.id,
        }),
      ]);

      const result = await loadShareWithParent({
        documentId: document.id,
        user: member,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.parentShare).toBeNull();
    });

    it("should not return an expired parentShare", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
        expiresAt: subDays(new Date(), 1),
      });

      const result = await loadShareWithParent({
        documentId: childDocument.id,
        user,
      });

      expect(result.parentShare).toBeNull();
    });

    it("should return parentShare when the document has no share of its own", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const parentShare = await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      const result = await loadShareWithParent({
        documentId: childDocument.id,
        user,
      });

      expect(result.share).toBeNull();
      expect(result.parentShare?.id).toEqual(parentShare.id);
    });

    it("should not return a parent share whose tree excludes a restricted document", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const parent = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const { document, member } = await buildRestrictedDocument({
        collectionId: collection.id,
        parentDocumentId: parent.id,
        userId: user.id,
        teamId: user.teamId,
      });
      await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: parent.id,
      });
      await buildShare({
        userId: user.id,
        teamId: user.teamId,
        collectionId: collection.id,
      });

      const result = await loadShareWithParent({
        documentId: document.id,
        user: member,
      });

      expect(result.parentShare).toBeNull();
    });

    it("should return a parent share whose creator can read the restricted document", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const parent = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const { document, member } = await buildRestrictedDocument({
        collectionId: collection.id,
        parentDocumentId: parent.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const parentShare = await buildShare({
        includeChildDocuments: true,
        userId: member.id,
        teamId: user.teamId,
        documentId: parent.id,
      });

      const result = await loadShareWithParent({
        documentId: document.id,
        user: member,
      });

      expect(result.parentShare?.id).toEqual(parentShare.id);
    });

    it("should return parentShare from a grandparent document", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const grandchildDocument = await buildDocument({
        parentDocumentId: childDocument.id,
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const parentShare = await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      const result = await loadShareWithParent({
        documentId: grandchildDocument.id,
        user,
      });

      expect(result.share).toBeNull();
      expect(result.parentShare?.id).toEqual(parentShare.id);
    });

    it("should not return a parent document share for a draft", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const draft = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        publishedAt: null,
        userId: user.id,
        teamId: user.teamId,
      });
      await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      const result = await loadShareWithParent({
        documentId: draft.id,
        user,
      });

      expect(result.share).toBeNull();
      expect(result.parentShare).toBeNull();
    });

    it("should not return a parent document share for an archived document", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const archived = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        archivedAt: new Date(),
        userId: user.id,
        teamId: user.teamId,
      });
      await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      const result = await loadShareWithParent({
        documentId: archived.id,
        user,
      });

      expect(result.share).toBeNull();
      expect(result.parentShare).toBeNull();
    });

    it("should return no shares for a top-level document without a share", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });

      const result = await loadShareWithParent({
        documentId: document.id,
        user,
      });

      expect(result.share).toBeNull();
      expect(result.parentShare).toBeNull();
    });

    it("should not return parentShare when the user cannot read the document", async () => {
      const admin = await buildUser();
      const member = await buildUser({ teamId: admin.teamId });
      const collection = await buildCollection({
        permission: null,
        userId: admin.id,
        teamId: admin.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: admin.id,
        teamId: admin.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: admin.id,
        teamId: admin.teamId,
      });
      await buildShare({
        includeChildDocuments: true,
        userId: admin.id,
        teamId: admin.teamId,
        documentId: document.id,
      });

      await expect(
        loadShareWithParent({ documentId: childDocument.id, user: member })
      ).rejects.toThrow("Resource not found");
    });

    it("should return the share of a draft without a collection", async () => {
      const user = await buildUser();
      const document = await buildDocument({
        collectionId: null,
        publishedAt: null,
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      const result = await loadShareWithParent({
        documentId: document.id,
        user,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.parentShare).toBeNull();
    });

    it("should not return parent document share when user cannot read the parent document", async () => {
      const admin = await buildUser();
      const member = await buildUser({ teamId: admin.teamId });
      const collection = await buildCollection({
        permission: null,
        userId: admin.id,
        teamId: admin.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: admin.id,
        teamId: admin.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        collectionId: collection.id,
        userId: admin.id,
        teamId: admin.teamId,
      });
      await UserMembership.create({
        userId: member.id,
        documentId: childDocument.id,
        permission: DocumentPermission.Read,
        createdById: admin.id,
      });
      const [, share] = await Promise.all([
        buildShare({
          includeChildDocuments: true,
          userId: admin.id,
          teamId: admin.teamId,
          documentId: document.id,
        }),
        buildShare({
          userId: admin.id,
          teamId: admin.teamId,
          documentId: childDocument.id,
        }),
      ]);

      const result = await loadShareWithParent({
        documentId: childDocument.id,
        user: member,
      });

      expect(result.share?.id).toEqual(share.id);
      expect(result.parentShare).toBeNull();
    });

    it("should throw error when the requested document is not part of the share (includeChildDocuments = true)", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const anotherDocument = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        includeChildDocuments: true,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      await expect(
        loadPublicShare({ id: share.id, documentId: anotherDocument.id })
      ).rejects.toThrow();
    });

    it("should throw error when the requested document is not part of the share (includeChildDocuments = false)", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const anotherDocument = await buildDocument({
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        includeChildDocuments: false,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      await expect(
        loadPublicShare({ id: share.id, documentId: anotherDocument.id })
      ).rejects.toThrow();
    });

    it("should throw error when the child document is requested for a share with includeChildDocuments = false", async () => {
      const user = await buildUser();
      const collection = await buildCollection({
        userId: user.id,
        teamId: user.teamId,
      });
      const document = await buildDocument({
        collectionId: collection.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const childDocument = await buildDocument({
        parentDocumentId: document.id,
        userId: user.id,
        teamId: user.teamId,
      });
      const share = await buildShare({
        includeChildDocuments: false,
        userId: user.id,
        teamId: user.teamId,
        documentId: document.id,
      });

      await expect(
        loadPublicShare({ id: share.id, documentId: childDocument.id })
      ).rejects.toThrow();
    });
  });

  describe("inactive share when requested with id", () => {
    it("should throw error when share has expired", async () => {
      const share = await buildShare({
        expiresAt: subDays(new Date(), 1),
      });

      await expect(loadPublicShare({ id: share.id })).rejects.toThrow();
    });

    it("should return share when expiry is in the future", async () => {
      const share = await buildShare({
        expiresAt: addDays(new Date(), 1),
      });

      const result = await loadPublicShare({ id: share.id });
      expect(result.share.id).toEqual(share.id);
    });

    it("should throw error when share is not published", async () => {
      const share = await buildShare({
        published: false,
      });

      await expect(loadPublicShare({ id: share.id })).rejects.toThrow();
    });

    it("should throw error when team has disabled sharing", async () => {
      const team = await buildTeam({
        sharing: false,
      });
      const share = await buildShare({
        teamId: team.id,
      });

      await expect(loadPublicShare({ id: share.id })).rejects.toThrow();
    });

    it("should throw error when team is suspended", async () => {
      const team = await buildTeam({
        suspendedAt: new Date(),
      });
      const share = await buildShare({
        teamId: team.id,
      });

      await expect(loadPublicShare({ id: share.id })).rejects.toThrow();
    });

    it("should throw error when collection has disabled sharing", async () => {
      const collection = await buildCollection({
        sharing: false,
      });
      const share = await buildShare({
        collectionId: collection.id,
        teamId: collection.teamId,
      });

      await expect(loadPublicShare({ id: share.id })).rejects.toThrow();
    });

    it("should throw error when collection is archived", async () => {
      const collection = await buildCollection({
        archivedAt: new Date(),
      });
      const share = await buildShare({
        collectionId: collection.id,
        teamId: collection.teamId,
      });

      await expect(loadPublicShare({ id: share.id })).rejects.toThrow();
    });

    it("should throw error when document is archived", async () => {
      const document = await buildDocument({
        archivedAt: new Date(),
      });
      const share = await buildShare({
        documentId: document.id,
        teamId: document.teamId,
      });

      await expect(loadPublicShare({ id: share.id })).rejects.toThrow();
    });

    it("should throw error when share belongs to another team", async () => {
      const team = await buildTeam();
      const share = await buildShare();

      await expect(
        loadPublicShare({ id: share.id, teamId: team.id })
      ).rejects.toThrow("Resource not found");
    });
  });
});
