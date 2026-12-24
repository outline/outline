import { DeprecationValidation } from "@shared/validations";
import { CollectionPermission, Scope } from "@shared/types";
import { Collection, type User, UserMembership } from "@server/models";
import {
  buildAdmin,
  buildCollection,
  buildGuestUser,
  buildOAuthAuthentication,
  buildPersonalCollection,
  buildShare,
  buildUser,
} from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import {
  buildOAuthUser,
  callMcpTool,
  parseMcpListContent,
} from "@server/test/McpHelper";

const server = getTestServer();

describe("collection tools", () => {
  it("list_collections returns user collections", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });

    const res = await callMcpTool(server, accessToken, "list_collections");
    const data = parseMcpListContent<{ id: string; url: string }>(
      res?.result?.content
    );

    expect(data.length).toBeGreaterThanOrEqual(1);
    const ids = data.map((c) => c.id);
    expect(ids).toContain(collection.id);

    const match = data.find((c) => c.id === collection.id);
    expect(match).toBeDefined();
    expect(match!.url).toMatch(/^https?:\/\//);
  });

  it("list_collections only returns shareUrl to users and tokens that can read shares", async () => {
    const author = await buildUser();
    const collection = await buildCollection({
      teamId: author.teamId,
      userId: author.id,
      permission: null,
    });
    const share = await buildShare({
      teamId: author.teamId,
      userId: author.id,
      collectionId: collection.id,
    });
    const guest = await buildGuestUser({ teamId: author.teamId });
    await UserMembership.create({
      userId: guest.id,
      collectionId: collection.id,
      permission: CollectionPermission.Read,
      createdById: author.id,
    });

    const listAs = async (user: User, scope: string[]) => {
      const auth = await buildOAuthAuthentication({ user, scope });
      const res = await callMcpTool(
        server,
        auth.accessToken!,
        "list_collections"
      );
      const match = parseMcpListContent<{ id: string; shareUrl?: string }>(
        res?.result?.content
      ).find((item) => item.id === collection.id);
      expect(match).toBeDefined();
      return match?.shareUrl;
    };

    expect(await listAs(author, [Scope.Read])).toContain(`/s/${share.id}`);
    expect(await listAs(author, ["collections:read"])).toBeUndefined();
    expect(await listAs(guest, [Scope.Read])).toBeUndefined();

    await collection.update({ sharing: false });
    expect(await listAs(author, [Scope.Read])).toBeUndefined();
  });

  it("list_collections marks the personal collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const personal = await buildPersonalCollection(user);

    const res = await callMcpTool(server, accessToken, "list_collections");
    const data = parseMcpListContent<{ id: string; isPersonal: boolean }>(
      res?.result?.content
    );

    expect(data.find((c) => c.id === personal.id)?.isPersonal).toBe(true);
    expect(data.find((c) => c.id === collection.id)?.isPersonal).toBe(false);
  });

  it("list_collections filters by name ignoring case", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      name: "Product Design",
      teamId: user.teamId,
      userId: user.id,
    });
    const other = await buildCollection({
      name: "Something else",
      teamId: user.teamId,
      userId: user.id,
    });

    const res = await callMcpTool(server, accessToken, "list_collections", {
      query: "duct des",
    });
    const data = parseMcpListContent<{ id: string }>(res?.result?.content);

    const ids = data.map((c) => c.id);
    expect(ids).toContain(collection.id);
    expect(ids).not.toContain(other.id);
  });

  it("list_collections does not return collections from another team", async () => {
    const { accessToken } = await buildOAuthUser();
    const otherUser = await buildUser();
    const otherCollection = await buildCollection({
      teamId: otherUser.teamId,
      userId: otherUser.id,
    });

    const res = await callMcpTool(server, accessToken, "list_collections");
    const data = parseMcpListContent<{ id: string }>(res?.result?.content);

    const ids = data.map((c: { id: string }) => c.id);
    expect(ids).not.toContain(otherCollection.id);
  });

  it("create_collection creates with name, description, icon, color", async () => {
    const { accessToken } = await buildOAuthUser();

    const res = await callMcpTool(server, accessToken, "create_collection", {
      name: "Test Collection",
      description: "A **test** description",
      icon: "rocket",
      color: "#FF0000",
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.name).toEqual("Test Collection");
    expect(data.id).toBeDefined();
    expect(data.url).toMatch(/^https?:\/\//);

    const collection = await Collection.findByPk(data.id, {
      rejectOnEmpty: true,
    });
    expect(collection.description).toEqual("A **test** description");
    expect(collection.icon).toEqual("rocket");
    expect(collection.color).toEqual("#FF0000");
    expect(collection.permission).toEqual(null);
  });

  it("create_collection and update_collection set owners", async () => {
    const { user, accessToken } = await buildOAuthUser({ role: "admin" });
    const owner = await buildUser({ teamId: user.teamId });
    const other = await buildUser({ teamId: user.teamId });

    const created = await callMcpTool(
      server,
      accessToken,
      "create_collection",
      {
        name: "Owned",
        ownerIds: [owner.id],
      }
    );
    const { id } = JSON.parse(created?.result?.content?.[0]?.text ?? "{}");
    const collection = await Collection.findByPk(id, { rejectOnEmpty: true });
    expect(collection.ownerIds).toEqual([owner.id]);

    const updated = await callMcpTool(
      server,
      accessToken,
      "update_collection",
      {
        id,
        ownerIds: [other.id],
      }
    );
    expect(updated?.result?.isError).toBeFalsy();

    await collection.reload();
    expect(collection.ownerIds).toEqual([other.id]);
    const membership = await UserMembership.findOne({
      where: { collectionId: id, userId: other.id },
      rejectOnEmpty: true,
    });
    expect(membership.permission).toEqual(CollectionPermission.Admin);
  });

  it("update_collection updates fields on existing collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });

    const res = await callMcpTool(server, accessToken, "update_collection", {
      id: collection.id,
      name: "Updated Name",
      description: "Updated description",
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.name).toEqual("Updated Name");
    expect(data.url).toMatch(/^https?:\/\//);

    await collection.reload();
    expect(collection.description).toEqual("Updated description");
  });

  it("update_collection does not rename a personal collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildPersonalCollection(user);

    const res = await callMcpTool(server, accessToken, "update_collection", {
      id: collection.id,
      name: "Notes",
    });

    expect(res?.result?.isError).toBe(true);
    await collection.reload();
    expect(collection.name).toEqual("Personal");
  });

  it("update_collection errors when no fields are provided to update", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });

    const res = await callMcpTool(server, accessToken, "update_collection", {
      id: collection.id,
    });

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      "The update resulted in no changes to the collection"
    );
  });

  it("update_collection errors when provided fields are identical to the current collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });

    const res = await callMcpTool(server, accessToken, "update_collection", {
      id: collection.id,
      name: collection.name,
    });

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      "The update resulted in no changes to the collection"
    );
  });
});

describe.each([false, true])("delete_collection with archive=%s", (archive) => {
  it.each([undefined, "  Replaced by a new guide.  ", null, "   "])(
    "saves reason %j with the status change",
    async (reason) => {
      const { user, accessToken } = await buildOAuthUser();
      const collection = await buildCollection({
        teamId: user.teamId,
        userId: user.id,
      });
      await buildCollection({ teamId: user.teamId });

      const res = await callMcpTool(server, accessToken, "delete_collection", {
        id: collection.id,
        archive,
        reason,
      });

      expect(res?.result?.isError).toBeFalsy();
      expect(JSON.parse(res?.result?.content?.[0]?.text ?? "{}").success).toBe(
        true
      );
      await collection.reload({ paranoid: false });
      expect(collection.deprecatedReason).toBe(reason?.trim() || null);
      expect(
        archive ? collection.archivedAt : collection.deletedAt
      ).not.toBeNull();
    }
  );

  it("rejects an oversized reason without changing the item", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    await buildCollection({ teamId: user.teamId });

    const res = await callMcpTool(server, accessToken, "delete_collection", {
      id: collection.id,
      archive,
      reason: "x".repeat(DeprecationValidation.maxReasonLength + 1),
    });

    expect(res?.result?.isError).toBe(true);
    await collection.reload();
    expect(collection.deprecatedReason).toBeNull();
    expect(collection.archivedAt).toBeNull();
    expect(collection.deletedAt).toBeNull();
  });

  it("checks permissions before saving the reason", async () => {
    const { user } = await buildOAuthUser();
    const { accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    await buildCollection({ teamId: user.teamId });

    const res = await callMcpTool(server, accessToken, "delete_collection", {
      id: collection.id,
      archive,
      reason: "No longer needed",
    });

    expect(res?.result?.isError).toBe(true);
    await collection.reload();
    expect(collection.deprecatedReason).toBeNull();
    expect(collection.archivedAt).toBeNull();
    expect(collection.deletedAt).toBeNull();
  });
});

describe("delete_collection", () => {
  it("requires the archive scope to archive a collection", async () => {
    const user = await buildAdmin();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    await buildCollection({ teamId: user.teamId });
    const auth = await buildOAuthAuthentication({
      user,
      scope: ["/api/collections.delete"],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "delete_collection",
      { id: collection.id, archive: true }
    );

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      "Access token does not have access to this resource"
    );
    await collection.reload();
    expect(collection.archivedAt).toBeNull();
  });

  it("archives a collection with the archive scope", async () => {
    const user = await buildAdmin();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    await buildCollection({ teamId: user.teamId });
    const auth = await buildOAuthAuthentication({
      user,
      scope: ["/api/collections.delete", "/api/collections.archive"],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "delete_collection",
      { id: collection.id, archive: true }
    );

    expect(res?.result?.isError).toBeFalsy();
    await collection.reload();
    expect(collection.archivedAt).not.toBeNull();
  });

  it.each([undefined, null, "   "])(
    "preserves or clears the archive reason when deleting with reason %j",
    async (reason) => {
      const { user, accessToken } = await buildOAuthUser();
      const collection = await buildCollection({
        teamId: user.teamId,
        userId: user.id,
      });
      await buildCollection({ teamId: user.teamId });
      await collection.update({
        archivedAt: new Date(),
        deprecatedReason: "Archived reason",
      });

      const res = await callMcpTool(server, accessToken, "delete_collection", {
        id: collection.id,
        reason,
      });

      expect(res?.result?.isError).toBeFalsy();
      expect(JSON.parse(res?.result?.content?.[0]?.text ?? "{}").success).toBe(
        true
      );
      await collection.reload({ paranoid: false });
      expect(collection.deletedAt).not.toBeNull();
      expect(collection.deprecatedReason).toBe(
        reason === undefined ? "Archived reason" : null
      );
    }
  );
});
