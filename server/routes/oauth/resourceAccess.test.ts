import { randomUUID } from "node:crypto";
import { type ResourceAccessGrant, Scope } from "@shared/types";
import { OAuthAuthentication } from "@server/models";
import type { User } from "@server/models";
import {
  buildAdmin,
  buildCollection,
  buildDocument,
  buildOAuthAuthentication,
  buildOAuthClient,
  buildUser,
} from "@server/test/factories";
import { callMcpTool } from "@server/test/McpHelper";
import { getTestServer, toFormData } from "@server/test/support";

const server = getTestServer();

async function buildToken(user: User, resourceAccess?: ResourceAccessGrant) {
  const auth = await buildOAuthAuthentication({
    user,
    scope: [Scope.Read, Scope.Write],
    resourceAccess,
  });
  return auth.accessToken!;
}

const request = (path: string, token: string, body = {}) =>
  server.post(path, { headers: { Authorization: `Bearer ${token}` }, body });

const ids = (items: { id: string }[]) => items.map((item) => item.id).sort();

async function buildContent() {
  const user = await buildAdmin();
  const build = { teamId: user.teamId, userId: user.id };
  const granted = await buildCollection(build);
  const other = await buildCollection(build);
  const inGranted = await buildDocument({
    ...build,
    collectionId: granted.id,
    title: "Keyword one",
  });
  const parent = await buildDocument({
    ...build,
    collectionId: other.id,
    title: "Keyword two",
  });
  const outside = await buildDocument({
    ...build,
    collectionId: other.id,
    title: "Keyword three",
  });
  return { user, build, granted, other, inGranted, parent, outside };
}

describe("OAuth resource access", () => {
  it("should limit lists, search and direct reads", async () => {
    const { user, build, granted, other, inGranted, parent, outside } =
      await buildContent();
    const token = await buildToken(user, {
      collectionIds: [granted.id],
      documentIds: [parent.id],
    });

    // Nested after the token was issued.
    const child = await buildDocument({
      ...build,
      collectionId: other.id,
      parentDocumentId: parent.id,
      title: "Keyword four",
    });
    const expected = ids([inGranted, parent, child]);

    const list = await request("/api/documents.list", token);
    expect(ids((await list.json()).data)).toEqual(expected);

    const search = await request("/api/documents.search_titles", token, {
      query: "Keyword",
    });
    expect(ids((await search.json()).data)).toEqual(expected);

    for (const includeListOnly of [false, true]) {
      const res = await request("/api/collections.list", token, {
        includeListOnly,
      });
      expect(ids((await res.json()).data)).toEqual([granted.id]);
    }

    for (const document of [inGranted, parent, child]) {
      const res = await request("/api/documents.info", token, {
        id: document.id,
      });
      expect(res.status).toEqual(200);
    }
    const info = await request("/api/documents.info", token, {
      id: outside.id,
    });
    expect(info.status).toEqual(403);
    const structure = await request("/api/collections.documents", token, {
      id: other.id,
    });
    expect(structure.status).toEqual(403);
  });

  it("should limit MCP tools", async () => {
    const { user, granted, other, inGranted, outside } = await buildContent();
    const token = await buildToken(user, {
      collectionIds: [granted.id],
      documentIds: [],
    });
    const fetch = (id: string) =>
      callMcpTool(server, token, "fetch", { resource: "document", id });

    expect((await fetch(inGranted.id))?.result?.isError).toBeFalsy();
    expect((await fetch(outside.id))?.result?.isError).toBe(true);

    const create = (collectionId?: string) =>
      callMcpTool(server, token, "create_document", {
        title: "New",
        collectionId,
      });
    expect((await create(granted.id))?.result?.isError).toBeFalsy();
    expect((await create(other.id))?.result?.isError).toBe(true);
    expect((await create())?.result?.isError).toBe(true);

    const move = await callMcpTool(server, token, "move_document", {
      id: inGranted.id,
      collectionId: other.id,
    });
    expect(move?.result?.isError).toBe(true);
  });

  it("should reject methods that could widen access", async () => {
    const { user, granted } = await buildContent();
    const token = await buildToken(user, {
      collectionIds: [granted.id],
      documentIds: [],
    });

    for (const path of [
      "/api/apiKeys.create",
      "/api/collections.export_all",
      "/api/fileOperations.list",
      "/api/webhookSubscriptions.list",
      "/api/events.list",
      "/api/attachments.list",
    ]) {
      const res = await request(path, token, {
        name: "Test",
        type: "export_all",
      });
      expect(res.status).toEqual(403);
    }
  });

  it("should not limit authentications without resource access", async () => {
    const { user, outside } = await buildContent();
    const token = await buildToken(user);
    const res = await request("/api/documents.info", token, {
      id: outside.id,
    });
    expect(res.status).toEqual(200);
  });

  describe("consent", () => {
    const authorize = (user: User, clientId: string, access?: unknown) =>
      server.post("/oauth/authorize", user, {
        redirect: "manual",
        body: {
          client_id: clientId,
          response_type: "code",
          redirect_uri: "https://example.com/oauth/callback",
          state: "state",
          scope: "read",
          ...(access === undefined
            ? {}
            : {
                resource_access:
                  typeof access === "string" ? access : JSON.stringify(access),
              }),
        },
      });

    const buildClient = (user: User) =>
      buildOAuthClient({
        teamId: user.teamId,
        clientType: "confidential",
        redirectUris: ["https://example.com/oauth/callback"],
      });

    it("should keep the choice when the code is exchanged and refreshed", async () => {
      const { user, granted, parent } = await buildContent();
      const client = await buildClient(user);
      const access = { collectionIds: [granted.id], documentIds: [parent.id] };
      const res = await authorize(user, client.clientId, access);
      expect(res.status).toEqual(302);
      const code = new URL(res.headers.get("location") ?? "").searchParams.get(
        "code"
      );

      const exchange = async (params: Record<string, string>) => {
        const response = await server.post("/oauth/token", {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: toFormData({
            client_id: client.clientId,
            client_secret: client.clientSecret,
            ...params,
          }),
        });
        expect(response.status).toEqual(200);
        return response.json();
      };

      const issued = await exchange({
        grant_type: "authorization_code",
        redirect_uri: "https://example.com/oauth/callback",
        code: code ?? "",
      });
      const refreshed = await exchange({
        grant_type: "refresh_token",
        refresh_token: issued.refresh_token,
      });

      const authentication = await OAuthAuthentication.findByAccessToken(
        refreshed.access_token
      );
      expect(authentication?.resourceAccess).toEqual(access);
    });

    it("should reject a choice that is malformed or empty", async () => {
      const user = await buildUser();
      const client = await buildClient(user);
      for (const access of [
        "",
        "null",
        "not json",
        { collectionIds: [], documentIds: [] },
        { collectionIds: [randomUUID()] },
      ]) {
        const res = await authorize(user, client.clientId, access);
        expect(res.status).toEqual(400);
      }
    });

    it("should reject content that the user cannot read", async () => {
      const user = await buildUser();
      const client = await buildClient(user);
      const collection = await buildCollection({
        teamId: user.teamId,
        permission: null,
      });
      const res = await authorize(user, client.clientId, {
        collectionIds: [collection.id],
        documentIds: [],
      });
      expect(res.status).toEqual(400);
    });
  });
});
