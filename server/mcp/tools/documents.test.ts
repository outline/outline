import { faker } from "@faker-js/faker";
import { DeprecationValidation } from "@shared/validations";
import {
  CollectionPermission,
  DocumentPermission,
  Scope,
  TeamPreference,
} from "@shared/types";
import {
  buildApiKey,
  buildUser,
  buildViewer,
  buildCollection,
  buildDocument,
  buildDraftDocument,
  buildGuestUser,
  buildShare,
  buildTemplate,
  buildOAuthAuthentication,
  buildGroup,
} from "@server/test/factories";
import {
  Attachment,
  Collection,
  Document,
  GroupMembership,
  SearchQuery,
  type User,
  UserMembership,
} from "@server/models";
import { SearchQuerySource } from "@server/models/SearchQuery";
import { DocumentHelper } from "@server/models/helpers/DocumentHelper";
import { getTestServer } from "@server/test/support";
import {
  buildOAuthUser,
  callMcpTool,
  parseMcpListContent,
} from "@server/test/McpHelper";

const server = getTestServer();

describe("list_documents", () => {
  describe("shareUrl", () => {
    const buildSharedDocument = async () => {
      const author = await buildUser();
      const collection = await buildCollection({
        teamId: author.teamId,
        userId: author.id,
      });
      const document = await buildDocument({
        teamId: author.teamId,
        userId: author.id,
        collectionId: collection.id,
        title: "Shareable",
      });
      const share = await buildShare({
        teamId: author.teamId,
        userId: author.id,
        documentId: document.id,
      });
      return { author, collection, document, share };
    };

    // Covers the recent, full-text and exact match paths.
    const listShareUrls = async (accessToken: string, document: Document) => {
      const responses = await Promise.all(
        [{}, { query: "Shareable" }, { query: document.urlId }].map((args) =>
          callMcpTool(server, accessToken, "list_documents", args)
        )
      );
      return responses.map((res) => {
        const match = parseMcpListContent<{
          document: { id: string };
          shareUrl?: string;
        }>(res?.result?.content).find(
          (item) => item.document.id === document.id
        );
        expect(match).toBeDefined();
        return match?.shareUrl;
      });
    };

    it("is returned to a member", async () => {
      const { author, document, share } = await buildSharedDocument();
      const { accessToken } = await buildOAuthUser({ teamId: author.teamId });

      const shareUrls = await listShareUrls(accessToken, document);

      expect(shareUrls).toEqual(
        Array(3).fill(expect.stringContaining(`/s/${share.id}`))
      );
    });

    it("is omitted for guests", async () => {
      const { author, document } = await buildSharedDocument();
      const guest = await buildGuestUser({ teamId: author.teamId });
      await UserMembership.create({
        userId: guest.id,
        documentId: document.id,
        permission: DocumentPermission.Read,
        createdById: author.id,
      });
      const auth = await buildOAuthAuthentication({
        user: guest,
        scope: [Scope.Read],
      });

      expect(await listShareUrls(auth.accessToken!, document)).toEqual(
        Array(3).fill(undefined)
      );
    });

    it("is omitted when the token lacks share scope", async () => {
      const { author, document } = await buildSharedDocument();
      const auth = await buildOAuthAuthentication({
        user: author,
        scope: ["documents:read"],
      });

      expect(await listShareUrls(auth.accessToken!, document)).toEqual(
        Array(3).fill(undefined)
      );
    });

    it("is omitted when sharing is disabled for the collection", async () => {
      const { author, collection, document } = await buildSharedDocument();
      await collection.update({ sharing: false });
      const { accessToken } = await buildOAuthUser({ teamId: author.teamId });

      expect(await listShareUrls(accessToken, document)).toEqual(
        Array(3).fill(undefined)
      );
    });
  });

  it("returns recent documents", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "list_documents");
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );

    const ids = data.map((d: { document: { id: string } }) => d.document.id);
    expect(ids).toContain(document.id);

    const match = data.find(
      (d: { document: { id: string } }) => d.document.id === document.id
    ) as { document: { url: string } };
    expect(match.document.url).toMatch(/^https?:\/\//);
    expect(
      (match.document as { commentCount?: number }).commentCount
    ).toBeUndefined();
  });

  it.each([undefined, "pagination"])(
    "returns nextOffset until the last page with query %s",
    async (query) => {
      const { user, accessToken } = await buildOAuthUser();
      for (let i = 0; i < 2; i++) {
        await buildDocument({
          teamId: user.teamId,
          userId: user.id,
          title: "pagination",
        });
      }

      const listPage = async (offset: number) => {
        const res = await callMcpTool(server, accessToken, "list_documents", {
          query,
          offset,
          limit: 1,
        });
        return parseMcpListContent<{ nextOffset?: number }>(
          res?.result?.content
        ).map((result) => result.nextOffset);
      };

      expect(await listPage(0)).toEqual([1]);
      expect(await listPage(1)).toEqual([undefined]);
    }
  );

  it("does not return templates in recent documents", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const template = await buildTemplate({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "list_documents");
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );

    const ids = data.map((d: { document: { id: string } }) => d.document.id);
    expect(ids).toContain(document.id);
    expect(ids).not.toContain(template.id);
  });

  it("filters by collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection1 = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const collection2 = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const doc1 = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection1.id,
    });
    await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection2.id,
    });

    const res = await callMcpTool(server, accessToken, "list_documents", {
      collectionId: collection1.id,
    });
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );

    const ids = data.map((d: { document: { id: string } }) => d.document.id);
    expect(ids).toContain(doc1.id);
    expect(
      data.every(
        (d: { document: { collectionId: string } }) =>
          d.document.collectionId === collection1.id
      )
    ).toBe(true);
  });

  it("filters by a collection referenced by urlId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "list_documents", {
      collectionId: collection.urlId,
    });

    expect(res?.result?.isError).toBeUndefined();
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );
    const ids = data.map((d: { document: { id: string } }) => d.document.id);
    expect(ids).toEqual([document.id]);
  });

  it("returns an exact match in a collection referenced by urlId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "list_documents", {
      query: document.id,
      collectionId: collection.urlId,
    });

    expect(res?.result?.isError).toBeUndefined();
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );
    expect(data[0].document.id).toEqual(document.id);
  });

  it("returns an exact match owned through its collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const owner = await buildUser({ teamId: user.teamId });
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      ownerIds: [owner.id],
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "list_documents", {
      query: document.id,
      ownerId: owner.id,
    });

    expect(res?.result?.isError).toBeUndefined();
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );
    expect(data[0].document.id).toEqual(document.id);
  });

  it("returns documents shared directly with the user", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const author = await buildUser({ teamId: user.teamId });
    // A document in a private collection the user is not a member of, shared
    // directly with the user via a membership ("Shared with me").
    const collection = await buildCollection({
      teamId: author.teamId,
      userId: author.id,
      permission: null,
    });
    const document = await buildDocument({
      teamId: author.teamId,
      userId: author.id,
      collectionId: collection.id,
      title: "Metaphysics",
    });
    await UserMembership.create({
      documentId: document.id,
      userId: user.id,
      createdById: author.id,
      permission: DocumentPermission.Read,
    });

    const res = await callMcpTool(server, accessToken, "list_documents");
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );

    const ids = data.map((d: { document: { id: string } }) => d.document.id);
    expect(ids).toContain(document.id);
  });

  it("returns documents shared with the user via a group", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const author = await buildUser({ teamId: user.teamId });
    const collection = await buildCollection({
      teamId: author.teamId,
      userId: author.id,
      permission: null,
    });
    const document = await buildDocument({
      teamId: author.teamId,
      userId: author.id,
      collectionId: collection.id,
      title: "Metaphysics",
    });

    const group = await buildGroup({ teamId: user.teamId });
    await group.$add("user", user, { through: { createdById: author.id } });
    await GroupMembership.create({
      createdById: author.id,
      groupId: group.id,
      documentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "list_documents");
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );

    const ids = data.map((d: { document: { id: string } }) => d.document.id);
    expect(ids).toContain(document.id);
  });

  it("does not return private documents via exact urlId match", async () => {
    const owner = await buildUser();
    const otherUser = await buildUser({ teamId: owner.teamId });

    const privateCollection = await buildCollection({
      teamId: owner.teamId,
      userId: owner.id,
      permission: null,
    });
    const privateDocument = await buildDocument({
      teamId: owner.teamId,
      userId: owner.id,
      collectionId: privateCollection.id,
      title: "Confidential",
    });

    const auth = await buildOAuthAuthentication({
      user: otherUser,
      scope: [Scope.Read],
    });

    const res = await callMcpTool(server, auth.accessToken!, "list_documents", {
      query: privateDocument.urlId,
    });

    expect(res?.result?.content).toEqual([{ type: "text", text: "[]" }]);

    const data = parseMcpListContent<{ document: { id: string } }>(
      res?.result?.content
    );
    const ids = data.map((d) => d.document.id);

    expect(res?.result?.isError).not.toBe(true);
    expect(ids).toHaveLength(0);
    expect(ids).not.toContain(privateDocument.id);
  });

  it("returns documents via exact urlId match when the user has access", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
      permission: CollectionPermission.ReadWrite,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const auth = await buildOAuthAuthentication({
      user,
      scope: [Scope.Read],
    });

    const res = await callMcpTool(server, auth.accessToken!, "list_documents", {
      query: document.urlId,
    });

    const data = (res?.result?.content ?? []).map((c: { text?: string }) =>
      JSON.parse(c.text ?? "{}")
    );
    const ids = data.map((d: { document: { id: string } }) => d.document.id);

    expect(ids).toContain(document.id);
  });

  it("excludes archived documents from search by default", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      title: "Blackberry",
    });
    const archived = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      title: "Blackberry",
      archivedAt: new Date(),
    });

    const res = await callMcpTool(server, accessToken, "list_documents", {
      query: "Blackberry",
    });
    const data = parseMcpListContent<{ document: { id: string } }>(
      res?.result?.content
    );
    const ids = data.map((d) => d.document.id);

    expect(ids).toContain(document.id);
    expect(ids).not.toContain(archived.id);
  });

  it("includes archived documents in search when requested", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const archived = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      title: "Blackberry",
      archivedAt: new Date(),
    });

    const res = await callMcpTool(server, accessToken, "list_documents", {
      query: "Blackberry",
      includeArchived: true,
    });
    const data = parseMcpListContent<{ document: { id: string } }>(
      res?.result?.content
    );
    const ids = data.map((d) => d.document.id);

    expect(ids).toContain(archived.id);
  });

  it("includes archived documents in recent documents when requested", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const archived = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      archivedAt: new Date(),
    });

    const excluded = parseMcpListContent<{ document: { id: string } }>(
      (await callMcpTool(server, accessToken, "list_documents"))?.result
        ?.content
    ).map((d) => d.document.id);
    expect(excluded).not.toContain(archived.id);

    const included = parseMcpListContent<{ document: { id: string } }>(
      (
        await callMcpTool(server, accessToken, "list_documents", {
          includeArchived: true,
        })
      )?.result?.content
    ).map((d) => d.document.id);
    expect(included).toContain(archived.id);
  });

  it("records the search query with an mcp source", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      title: "Metaphysics",
    });

    await callMcpTool(server, accessToken, "list_documents", {
      query: "Metaphysics",
    });

    const searchQuery = await SearchQuery.findOne({
      where: { teamId: user.teamId, userId: user.id },
    });
    expect(searchQuery?.source).toEqual(SearchQuerySource.MCP);
    expect(searchQuery?.query).toEqual("Metaphysics");
  });

  it("requires the search scope to search documents", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      title: "Metaphysics",
    });
    const auth = await buildOAuthAuthentication({
      user,
      scope: ["/api/documents.list"],
    });
    const apiKey = await buildApiKey({
      userId: user.id,
      scope: ["/api/documents.list"],
    });

    for (const token of [auth.accessToken!, apiKey.value!]) {
      const search = await callMcpTool(server, token, "list_documents", {
        query: "Metaphysics",
      });
      expect(search?.result?.isError).toBe(true);
      expect(search?.result?.content?.[0]?.text).toContain(
        "Access token does not have access to this resource"
      );

      const list = await callMcpTool(server, token, "list_documents");
      expect(list?.result?.isError).toBeFalsy();
      expect(JSON.stringify(list?.result?.content)).toContain(document.id);
    }

    expect(await SearchQuery.count({ where: { teamId: user.teamId } })).toEqual(
      0
    );
  });

  it.each([
    [["/api/documents.list", "/api/documents.search"]],
    [["documents:read"]],
    [["read"]],
    [["write"]],
  ])("searches documents with scope %j", async (scope) => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      title: "Metaphysics",
    });
    const auth = await buildOAuthAuthentication({ user, scope });

    const res = await callMcpTool(server, auth.accessToken!, "list_documents", {
      query: "Metaphysics",
    });

    expect(res?.result?.isError).toBeFalsy();
    expect(JSON.stringify(res?.result?.content)).toContain(document.id);
  });

  it("does not record a search query when listing recent documents", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    await callMcpTool(server, accessToken, "list_documents");

    expect(await SearchQuery.count({ where: { teamId: user.teamId } })).toEqual(
      0
    );
  });
});

describe("create_document", () => {
  it("attributes Markdown mentions to the authenticated user", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const mentioned = await buildUser({ teamId: user.teamId });

    const res = await callMcpTool(server, accessToken, "create_document", {
      title: "Mentions",
      collectionId: collection.id,
      text: `@[${mentioned.name}](mention://user/${mentioned.id})`,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
    expect(data.success).toBe(true);

    const document = await Document.findByPk(data.id, { rejectOnEmpty: true });
    expect(DocumentHelper.parseMentions(document)).toEqual([
      expect.objectContaining({ modelId: mentioned.id, actorId: user.id }),
    ]);
  });

  it("creates in the personal collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    user.team.setPreference(TeamPreference.PersonalDocs, true);
    await user.team.save();

    const res = await callMcpTool(server, accessToken, "create_document", {
      title: "Personal Document",
      collectionId: "personal",
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
    expect(data.success).toBe(true);

    const document = await Document.findByPk(data.id, { rejectOnEmpty: true });
    const collection = await Collection.findOne({
      where: { ownerId: user.id },
      rejectOnEmpty: true,
    });
    expect(document.collectionId).toEqual(collection.id);
  });

  it("creates in a collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });

    const res = await callMcpTool(server, accessToken, "create_document", {
      title: "New Document",
      text: "Hello world",
      collectionId: collection.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.title).toEqual("New Document");
    expect(data.id).toBeDefined();
    expect(data.url).toMatch(/^https?:\/\//);

    const document = await Document.findByPk(data.id, { rejectOnEmpty: true });
    expect(document.collectionId).toEqual(collection.id);
  });

  it("creates from HTML and preserves images as attachments", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const image =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

    const res = await callMcpTool(server, accessToken, "create_document", {
      title: "HTML Document",
      text: `<p>Hello <strong>HTML</strong></p><img alt="chart" src="data:image/png;base64,${image}" width="1" height="1">`,
      format: "html",
      collectionId: collection.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
    const attachmentCount = await Attachment.count({
      where: {
        teamId: user.teamId,
        userId: user.id,
        contentType: "image/png",
      },
    });

    expect(res?.result?.isError).toBeUndefined();
    expect(data.success).toBe(true);
    expect(data.title).toEqual("HTML Document");
    expect(attachmentCount).toEqual(1);

    const document = await Document.findByPk(data.id, { rejectOnEmpty: true });
    expect(document.collectionId).toEqual(collection.id);
    expect(document.text).toContain("Hello **HTML**");
    expect(document.text).toContain("/api/attachments.redirect?id=");
  });

  it("creates nested under parent document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const parent = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "create_document", {
      title: "Child Document",
      text: "Nested content",
      parentDocumentId: parent.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.title).toEqual("Child Document");

    const document = await Document.findByPk(data.id, { rejectOnEmpty: true });
    expect(document.parentDocumentId).toEqual(parent.id);
  });

  it.each(["markdown", "html"] as const)(
    "creates %s nested under a parent document referenced by urlId",
    async (format) => {
      const { user, accessToken } = await buildOAuthUser();
      const collection = await buildCollection({
        teamId: user.teamId,
        userId: user.id,
      });
      const parent = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        collectionId: collection.id,
      });

      const res = await callMcpTool(server, accessToken, "create_document", {
        title: "Child Document",
        text: format === "html" ? "<p>Nested content</p>" : "Nested content",
        format,
        parentDocumentId: parent.urlId,
      });

      expect(res?.result?.isError).toBeUndefined();
      const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
      const document = await Document.findByPk(data.id, {
        rejectOnEmpty: true,
      });
      expect(document.parentDocumentId).toEqual(parent.id);
      expect(document.collectionId).toEqual(collection.id);
    }
  );

  it("creates from a template", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const template = await buildTemplate({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      text: "Content from the template",
    });

    const res = await callMcpTool(server, accessToken, "create_document", {
      title: "From Template",
      collectionId: collection.id,
      templateId: template.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(res?.result?.isError).not.toBe(true);
    expect(data.success).toBe(true);
    expect(data.title).toEqual("From Template");

    const document = await Document.findByPk(data.id, { rejectOnEmpty: true });
    expect(document.templateId).toEqual(template.id);
    expect(document.text).toContain("Content from the template");
  });

  it("defaults the title to the template title", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const template = await buildTemplate({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      title: "Template Title",
    });

    const res = await callMcpTool(server, accessToken, "create_document", {
      collectionId: collection.id,
      templateId: template.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(res?.result?.isError).not.toBe(true);
    expect(data.success).toBe(true);
    expect(data.title).toEqual("Template Title");
  });

  it("does not allow creating from a template the user cannot access", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const otherUser = await buildUser();
    const otherCollection = await buildCollection({
      teamId: otherUser.teamId,
      userId: otherUser.id,
    });
    const template = await buildTemplate({
      teamId: otherUser.teamId,
      userId: otherUser.id,
      collectionId: otherCollection.id,
    });

    const res = await callMcpTool(server, accessToken, "create_document", {
      title: "From Template",
      collectionId: collection.id,
      templateId: template.id,
    });

    expect(res?.result?.isError).toBe(true);
  });

  it("requires template read scope to create from a template", async () => {
    const user = await buildUser();
    const template = await buildTemplate({
      teamId: user.teamId,
      userId: user.id,
    });
    const createOnly = await buildOAuthAuthentication({
      user,
      scope: ["documents:create"],
    });
    const withTemplates = await buildOAuthAuthentication({
      user,
      scope: ["documents:create", "templates:read"],
    });
    const input = { templateId: template.id, publish: false };

    const denied = await callMcpTool(
      server,
      createOnly.accessToken!,
      "create_document",
      input
    );
    expect(denied?.result?.isError).toBe(true);
    expect(
      await Document.unscoped().count({ where: { templateId: template.id } })
    ).toEqual(0);

    const allowed = await callMcpTool(
      server,
      withTemplates.accessToken!,
      "create_document",
      input
    );
    expect(allowed?.result?.isError).not.toBe(true);
  });

  it("does not allow a viewer to create a draft", async () => {
    const user = await buildViewer();
    const auth = await buildOAuthAuthentication({
      user,
      scope: [Scope.Read, Scope.Write, Scope.Create],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "create_document",
      {
        title: "Viewer Draft",
        text: "Should not be created",
        publish: false,
      }
    );

    expect(res?.result?.isError).toBe(true);

    const documents = await Document.unscoped().findAll({
      where: { createdById: user.id },
    });
    expect(documents.length).toEqual(0);
  });

  it("does not allow a viewer to create a document in a collection", async () => {
    const user = await buildViewer();
    const collection = await buildCollection({
      teamId: user.teamId,
      permission: CollectionPermission.ReadWrite,
    });
    const auth = await buildOAuthAuthentication({
      user,
      scope: [Scope.Read, Scope.Write, Scope.Create],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "create_document",
      {
        title: "Viewer Document",
        collectionId: collection.id,
      }
    );

    expect(res?.result?.isError).toBe(true);

    const documents = await Document.unscoped().findAll({
      where: { createdById: user.id },
    });
    expect(documents.length).toEqual(0);
  });
});

describe("update_document", () => {
  it("only returns shareUrl to users and tokens that can read shares", async () => {
    const author = await buildUser();
    const document = await buildDocument({
      teamId: author.teamId,
      userId: author.id,
    });
    const share = await buildShare({
      teamId: author.teamId,
      userId: author.id,
      documentId: document.id,
    });
    const guest = await buildGuestUser({ teamId: author.teamId });
    await UserMembership.create({
      userId: guest.id,
      documentId: document.id,
      permission: DocumentPermission.ReadWrite,
      createdById: author.id,
    });

    const updateAs = async (user: User, scope: string[]) => {
      const auth = await buildOAuthAuthentication({ user, scope });
      const res = await callMcpTool(
        server,
        auth.accessToken!,
        "update_document",
        { id: document.id, title: faker.lorem.words(4), includeContent: true }
      );
      const metadata = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
      expect(metadata.document.id).toEqual(document.id);
      return metadata.shareUrl;
    };

    expect(await updateAs(author, [Scope.Read, Scope.Write])).toContain(
      `/s/${share.id}`
    );
    expect(await updateAs(author, ["documents:write"])).toBeUndefined();
    expect(await updateAs(guest, [Scope.Read, Scope.Write])).toBeUndefined();
  });

  it("requires the unpublish scope to unpublish a document", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
    });
    const auth = await buildOAuthAuthentication({
      user,
      scope: ["/api/documents.update"],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "update_document",
      {
        id: document.id,
        publish: false,
      }
    );

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      "Access token does not have access to this resource"
    );
    await document.reload();
    expect(document.publishedAt).not.toBeNull();
  });

  it("unpublishes a document with the unpublish scope", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
    });
    const auth = await buildOAuthAuthentication({
      user,
      scope: ["/api/documents.update", "/api/documents.unpublish"],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "update_document",
      {
        id: document.id,
        publish: false,
      }
    );

    expect(res?.result?.isError).toBeFalsy();
    const reloaded = await Document.unscoped().findByPk(document.id);
    expect(reloaded?.publishedAt).toBeNull();
  });

  it.each([
    { input: { findText: "original", text: "replacement" }, field: "findText" },
    {
      input: { editMode: "replace", findText: "original", text: "replacement" },
      field: "findText",
    },
    {
      input: { editMode: "replace", findText: " ", text: "replacement" },
      field: "findText",
    },
    { input: { editMode: "patch", findText: "original" }, field: "text" },
    { input: { editMode: "patch", text: "replacement" }, field: "findText" },
    {
      input: { editMode: "patch", findText: "", text: "replacement" },
      field: "findText",
    },
    { input: { editMode: "append" }, field: "text" },
    { input: { editMode: "append", text: "" }, field: "text" },
    { input: { editMode: "prepend" }, field: "text" },
    { input: { editMode: "prepend", text: "" }, field: "text" },
  ])("rejects invalid edit parameters: $input", async ({ input, field }) => {
    const { user, accessToken } = await buildOAuthUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "original content",
    });
    const { title, text, revisionCount } = document;

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      title: "Must not change",
      ...input,
    });

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(field);
    expect(res?.result?.content?.[0]?.text).toContain("editMode");

    await document.reload();
    expect(document.title).toEqual(title);
    expect(document.text).toEqual(text);
    expect(document.revisionCount).toEqual(revisionCount);
  });

  it("rejects unknown parameters without changing the document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "original content",
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      mode: "append",
      find: "original",
      text: "replacement",
    });

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      'Unrecognized keys: "mode", "find"'
    );

    await document.reload();
    expect(document.text).toEqual("original content");
  });

  it.each([undefined, "replace"])(
    "allows an empty findText with editMode %s",
    async (editMode) => {
      const { user, accessToken } = await buildOAuthUser();
      const document = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        text: "original content",
      });

      const res = await callMcpTool(server, accessToken, "update_document", {
        id: document.id,
        editMode,
        findText: "",
        text: "replacement content",
      });

      expect(res?.result?.isError).toBeFalsy();
      await document.reload();
      expect(document.text).toEqual("replacement content");
    }
  );

  it.each([
    { editMode: "append", expected: "original contentadded content" },
    { editMode: "prepend", expected: "added contentoriginal content" },
  ])(
    "allows findText with $editMode for REST parity",
    async ({ editMode, expected }) => {
      const { user, accessToken } = await buildOAuthUser();
      const document = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        text: "original content",
      });

      const res = await callMcpTool(server, accessToken, "update_document", {
        id: document.id,
        editMode,
        findText: "original",
        text: "added content",
      });

      expect(res?.result?.isError).toBeFalsy();
      await document.reload();
      expect(document.text).toEqual(expected);
    }
  );

  it("allows empty patch text to delete the matched content", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      text: "the original sentence",
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      editMode: "patch",
      findText: "original ",
      text: "",
    });

    expect(res?.result?.isError).toBeFalsy();
    await document.reload();
    expect(document.text).toEqual("the sentence");
  });

  it("attributes Markdown mentions to the authenticated editor", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const author = await buildUser({ teamId: user.teamId });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: author.id,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      text: `@[Author](mention://user/${author.id})`,
    });
    expect(res?.result?.isError).toBeFalsy();

    await document.reload();
    expect(DocumentHelper.parseMentions(document)).toEqual([
      expect.objectContaining({ modelId: author.id, actorId: user.id }),
    ]);
  });

  it("does not create the personal collection when it is not used", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      title: "Renamed",
      collectionId: "personal",
    });
    expect(res?.result?.isError).toBeFalsy();
    expect(await Collection.count({ where: { ownerId: user.id } })).toEqual(0);

    await document.reload();
    expect(document.collectionId).toEqual(collection.id);
  });

  it("publishes a draft to the personal collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const document = await buildDraftDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: null,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      publish: true,
      collectionId: "personal",
    });
    expect(res?.result?.isError).toBeFalsy();

    const personal = await Collection.findOne({
      where: { ownerId: user.id },
      rejectOnEmpty: true,
    });
    await document.reload();
    expect(document.collectionId).toEqual(personal.id);
    expect(document.publishedAt).not.toBeNull();
  });

  it("publishes a draft to a collection referenced by urlId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDraftDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: null,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      publish: true,
      collectionId: collection.urlId,
    });
    expect(res?.result?.isError).toBeFalsy();

    await document.reload();
    expect(document.collectionId).toEqual(collection.id);
    expect(document.publishedAt).not.toBeNull();
  });

  it("updates title and text", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      title: "Updated Title",
      text: "Updated content",
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.title).toEqual("Updated Title");
    expect(data.url).toMatch(/^https?:\/\//);
    expect(res?.result?.content?.length).toEqual(1);

    await document.reload();
    expect(document.text).toContain("Updated content");
  });

  it("does not return content when patching by default", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      text: "the original sentence",
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      editMode: "patch",
      findText: "original",
      text: "patched",
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(res?.result?.isError).toBeUndefined();
    expect(data.success).toBe(true);
    expect(res?.result?.content?.length).toEqual(1);

    await document.reload();
    expect(document.text).toContain("the patched sentence");
  });

  it("returns the resulting content when includeContent is true", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      text: "the original sentence",
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      editMode: "patch",
      findText: "original",
      text: "patched",
      includeContent: true,
    });

    expect(res?.result?.isError).toBeUndefined();
    expect(res?.result?.content?.[1]?.text).toContain("the patched sentence");
  });

  it("errors when no fields are provided to update", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      text: "original text",
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
    });

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      "The update resulted in no changes to the document"
    );

    const reloaded = await Document.unscoped().findByPk(document.id);
    expect(reloaded?.text).toEqual("original text");
  });

  it("errors when provided fields are identical to the current document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      title: document.title,
    });

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      "The update resulted in no changes to the document"
    );
  });

  it("unpublishes a document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      publish: false,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(data.success).toBe(true);
    expect(data.id).toEqual(document.id);
    expect(res?.result?.isError).toBeUndefined();
  });

  it("fails to unpublish a document with children", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      parentDocumentId: document.id,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      publish: false,
    });

    expect(res?.result?.isError).toBe(true);
  });

  it("does not allow a viewer to publish their draft into a restricted collection", async () => {
    const viewer = await buildViewer();
    const collection = await buildCollection({
      teamId: viewer.teamId,
      permission: CollectionPermission.ReadWrite,
    });
    const draft = await buildDocument({
      teamId: viewer.teamId,
      userId: viewer.id,
      collectionId: null,
      publishedAt: null,
    });
    const auth = await buildOAuthAuthentication({
      user: viewer,
      scope: [Scope.Read, Scope.Write, Scope.Create],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "update_document",
      {
        id: draft.id,
        publish: true,
        collectionId: collection.id,
      }
    );

    expect(res?.result?.isError).toBe(true);

    const reloaded = await Document.unscoped().findByPk(draft.id);
    expect(reloaded?.collectionId).toBeNull();
    expect(reloaded?.publishedAt).toBeNull();
  });
});

describe("move_document", () => {
  it("moves a document to the personal collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "move_document", {
      id: document.id,
      collectionId: "personal",
    });
    expect(res?.result?.isError).toBeFalsy();

    const personal = await Collection.findOne({
      where: { ownerId: user.id },
      rejectOnEmpty: true,
    });
    await document.reload();
    expect(document.collectionId).toEqual(personal.id);
  });

  it("moves to a different collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection1 = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const collection2 = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection1.id,
    });

    const res = await callMcpTool(server, accessToken, "move_document", {
      id: document.id,
      collectionId: collection2.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(res?.result?.isError).toBeUndefined();
    expect(data.success).toBe(true);
    expect(data.id).toEqual(document.id);
    expect(data.breadcrumb).toEqual(collection2.name);

    await document.reload();
    expect(document.collectionId).toEqual(collection2.id);
  });

  it("moves under a parent document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const parent = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const child = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "move_document", {
      id: child.id,
      parentDocumentId: parent.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(res?.result?.isError).toBeUndefined();
    expect(data.success).toBe(true);
    expect(data.id).toEqual(child.id);

    await child.reload();
    expect(child.parentDocumentId).toEqual(parent.id);
  });

  it("moves under a parent document referenced by urlId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const parent = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    const child = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "move_document", {
      id: child.id,
      parentDocumentId: parent.urlId,
    });

    expect(res?.result?.isError).toBeUndefined();

    await child.reload();
    expect(child.parentDocumentId).toEqual(parent.id);
  });

  it("moves to a collection referenced by urlId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection1 = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const collection2 = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection1.id,
    });

    const res = await callMcpTool(server, accessToken, "move_document", {
      id: document.id,
      collectionId: collection2.urlId,
    });

    expect(res?.result?.isError).toBeUndefined();

    await document.reload();
    expect(document.collectionId).toEqual(collection2.id);
  });

  it("fails without collectionId or parentDocumentId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "move_document", {
      id: document.id,
    });

    expect(res?.result?.isError).toBe(true);
  });

  it("fails when nesting a document inside itself", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "move_document", {
      id: document.id,
      parentDocumentId: document.id,
    });

    expect(res?.result?.isError).toBe(true);
  });

  it("fails when nesting a document inside itself by urlId", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "move_document", {
      id: document.id,
      parentDocumentId: document.urlId,
    });

    expect(res?.result?.isError).toBe(true);
  });
});

describe("restore_document", () => {
  it("restores an archived document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      archivedAt: new Date(),
    });

    const res = await callMcpTool(server, accessToken, "restore_document", {
      id: document.id,
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");

    expect(res?.result?.isError).toBeUndefined();
    expect(data.success).toBe(true);
    expect(data.id).toEqual(document.id);

    const reloaded = await Document.unscoped().findByPk(document.id);
    expect(reloaded?.archivedAt).toBeNull();
  });

  it("restores a trashed document", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });
    await document.destroy();

    const res = await callMcpTool(server, accessToken, "restore_document", {
      id: document.id,
    });

    expect(res?.result?.isError).toBeUndefined();

    const reloaded = await Document.unscoped().findByPk(document.id, {
      paranoid: false,
    });
    expect(reloaded?.deletedAt).toBeNull();
  });

  it("restores into a different collection", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const source = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const destination = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: source.id,
      archivedAt: new Date(),
    });

    const res = await callMcpTool(server, accessToken, "restore_document", {
      id: document.id,
      collectionId: destination.id,
    });
    expect(res?.result?.isError).toBeUndefined();

    const reloaded = await Document.unscoped().findByPk(document.id);
    expect(reloaded?.collectionId).toEqual(destination.id);
  });

  it("fails for a viewer with read_write membership", async () => {
    const { user } = await buildOAuthUser();
    const viewer = await buildViewer({ teamId: user.teamId });
    const { accessToken } = await buildOAuthAuthentication({
      user: viewer,
      scope: [Scope.Read, Scope.Write, Scope.Create],
    });
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
      archivedAt: new Date(),
    });
    await UserMembership.create({
      userId: viewer.id,
      documentId: document.id,
      permission: DocumentPermission.ReadWrite,
      createdById: user.id,
    });

    const res = await callMcpTool(server, accessToken!, "restore_document", {
      id: document.id,
    });

    expect(res?.result?.isError).toBe(true);
    const reloaded = await Document.unscoped().findByPk(document.id);
    expect(reloaded?.archivedAt).not.toBeNull();
  });

  it("fails when the document is not archived or trashed", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "restore_document", {
      id: document.id,
    });

    expect(res?.result?.isError).toBe(true);
  });

  it("returns the same error for a document in another team", async () => {
    const { accessToken } = await buildOAuthUser();
    const document = await buildDocument({ archivedAt: new Date() });

    const res = await callMcpTool(server, accessToken, "restore_document", {
      id: document.id,
    });
    const unknown = await callMcpTool(server, accessToken, "restore_document", {
      id: faker.string.uuid(),
    });

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content).toEqual(unknown?.result?.content);

    const reloaded = await Document.unscoped().findByPk(document.id);
    expect(reloaded?.archivedAt).not.toBeNull();
  });
});

describe.each([false, true])("delete_document with archive=%s", (archive) => {
  it.each([undefined, "  Replaced by a new guide.  ", null, "   "])(
    "saves reason %j with the status change",
    async (reason) => {
      const { user, accessToken } = await buildOAuthUser();
      const collection = await buildCollection({
        teamId: user.teamId,
        userId: user.id,
      });
      const document = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        collectionId: collection.id,
      });

      const res = await callMcpTool(server, accessToken, "delete_document", {
        id: document.id,
        archive,
        reason,
      });

      expect(res?.result?.isError).toBeFalsy();
      expect(JSON.parse(res?.result?.content?.[0]?.text ?? "{}").success).toBe(
        true
      );
      await document.reload({ paranoid: false });
      expect(document.deprecatedReason).toBe(reason?.trim() || null);
      expect(archive ? document.archivedAt : document.deletedAt).not.toBeNull();
    }
  );

  it("rejects an oversized reason without changing the item", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "delete_document", {
      id: document.id,
      archive,
      reason: "x".repeat(DeprecationValidation.maxReasonLength + 1),
    });

    expect(res?.result?.isError).toBe(true);
    await document.reload();
    expect(document.deprecatedReason).toBeNull();
    expect(document.archivedAt).toBeNull();
    expect(document.deletedAt).toBeNull();
  });

  it("checks permissions before saving the reason", async () => {
    const { user } = await buildOAuthUser();
    const { accessToken } = await buildOAuthUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "delete_document", {
      id: document.id,
      archive,
      reason: "No longer needed",
    });

    expect(res?.result?.isError).toBe(true);
    await document.reload();
    expect(document.deprecatedReason).toBeNull();
    expect(document.archivedAt).toBeNull();
    expect(document.deletedAt).toBeNull();
  });
});

describe("delete_document", () => {
  it("requires the archive scope to archive a document", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
    });
    const auth = await buildOAuthAuthentication({
      user,
      scope: ["/api/documents.delete"],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "delete_document",
      {
        id: document.id,
        archive: true,
      }
    );

    expect(res?.result?.isError).toBe(true);
    expect(res?.result?.content?.[0]?.text).toContain(
      "Access token does not have access to this resource"
    );
    await document.reload();
    expect(document.archivedAt).toBeNull();
  });

  it("archives a document with the archive scope", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
    });
    const auth = await buildOAuthAuthentication({
      user,
      scope: ["/api/documents.delete", "/api/documents.archive"],
    });

    const res = await callMcpTool(
      server,
      auth.accessToken!,
      "delete_document",
      {
        id: document.id,
        archive: true,
      }
    );

    expect(res?.result?.isError).toBeFalsy();
    await document.reload();
    expect(document.archivedAt).not.toBeNull();
  });

  it.each([undefined, null, "   "])(
    "preserves or clears the archive reason when deleting with reason %j",
    async (reason) => {
      const { user, accessToken } = await buildOAuthUser();
      const collection = await buildCollection({
        teamId: user.teamId,
        userId: user.id,
      });
      const document = await buildDocument({
        teamId: user.teamId,
        userId: user.id,
        collectionId: collection.id,
      });
      await document.update({
        archivedAt: new Date(),
        deprecatedReason: "Archived reason",
      });

      const res = await callMcpTool(server, accessToken, "delete_document", {
        id: document.id,
        reason,
      });

      expect(res?.result?.isError).toBeFalsy();
      expect(JSON.parse(res?.result?.content?.[0]?.text ?? "{}").success).toBe(
        true
      );
      await document.reload({ paranoid: false });
      expect(document.deletedAt).not.toBeNull();
      expect(document.deprecatedReason).toBe(
        reason === undefined ? "Archived reason" : null
      );
    }
  );
});

describe("document owners", () => {
  it("creates a document with owners", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const owner = await buildUser({ teamId: user.teamId });

    const res = await callMcpTool(server, accessToken, "create_document", {
      title: "Owned",
      publish: false,
      ownerIds: [owner.id],
    });
    const data = JSON.parse(res?.result?.content?.[0]?.text ?? "{}");
    expect(data.success).toBe(true);

    const document = await Document.findByPk(data.id, { rejectOnEmpty: true });
    expect(document.ownerIds).toEqual([owner.id]);
  });

  it("updates the owners of a document", async () => {
    const { user, accessToken } = await buildOAuthUser({ role: "admin" });
    const owner = await buildUser({ teamId: user.teamId });
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      ownerIds: [owner.id],
    });
    expect(res?.result?.isError).toBeFalsy();

    await document.reload();
    expect(document.ownerIds).toEqual([owner.id]);

    const membership = await UserMembership.findOne({
      where: { documentId: document.id, userId: owner.id },
      rejectOnEmpty: true,
    });
    expect(membership.permission).toEqual(DocumentPermission.Admin);
  });

  it("rejects owner changes without manage permission", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const owner = await buildUser({ teamId: user.teamId });
    const collection = await buildCollection({
      teamId: user.teamId,
      permission: CollectionPermission.ReadWrite,
    });
    const document = await buildDocument({
      teamId: user.teamId,
      collectionId: collection.id,
    });

    const res = await callMcpTool(server, accessToken, "update_document", {
      id: document.id,
      ownerIds: [owner.id],
    });
    expect(res?.result?.isError).toBe(true);

    await document.reload();
    expect(document.ownerIds).toEqual([]);
  });

  it("filters documents by owner", async () => {
    const { user, accessToken } = await buildOAuthUser();
    const owner = await buildUser({ teamId: user.teamId });
    const owned = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
      ownerIds: [owner.id],
    });
    await buildDocument({ teamId: user.teamId, userId: user.id });

    const res = await callMcpTool(server, accessToken, "list_documents", {
      ownerId: owner.id,
    });
    const data = (res?.result?.content ?? []).map((c: { text: string }) =>
      JSON.parse(c.text)
    );
    expect(
      data.map((d: { document: { id: string } }) => d.document.id)
    ).toEqual([owned.id]);
  });
});
