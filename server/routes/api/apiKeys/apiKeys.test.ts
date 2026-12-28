import type { User } from "@server/models";
import {
  buildAdmin,
  buildApiKey,
  buildGuestUser,
  buildUser,
  buildViewer,
} from "@server/test/factories";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

describe("#apiKeys.create", () => {
  it("should allow creating an api key with expiry", async () => {
    const now = new Date();
    const user = await buildUser();

    const res = await server.post("/api/apiKeys.create", user, {
      body: {
        name: "My API Key",
        expiresAt: now.toISOString(),
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.name).toEqual("My API Key");
    expect(body.data.expiresAt).toEqual(now.toISOString());
    expect(body.data.lastActiveAt).toBeNull();
  });

  it("should allow creating an api key without expiry", async () => {
    const user = await buildUser();

    const res = await server.post("/api/apiKeys.create", user, {
      body: {
        name: "My API Key",
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.name).toEqual("My API Key");
    expect(body.data.expiresAt).toBeNull();
    expect(body.data.lastActiveAt).toBeNull();
  });

  it("should allow the wildcard scope", async () => {
    const user = await buildUser();

    const res = await server.post("/api/apiKeys.create", user, {
      body: {
        name: "My API Key",
        scope: ["*"],
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.scope).toEqual(["*"]);
  });

  it("should reject malformed scopes", async () => {
    const user = await buildUser();

    const res = await server.post("/api/apiKeys.create", user, {
      body: {
        name: "My API Key",
        scope: ["documents:read,documents:write"],
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(400);
    expect(body.message).toContain("Scope must be a valid API scope");
  });

  it("should allow creating an api key with scopes", async () => {
    const user = await buildUser();

    const res = await server.post("/api/apiKeys.create", user, {
      body: {
        name: "My API Key",
        scope: [
          "/api/documents.list",
          "/revisions.list",
          "*.info",
          "users.*",
          "collections:read",
          "read",
          "write",
        ],
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.name).toEqual("My API Key");
    expect(body.data.scope).toEqual([
      "/api/documents.list",
      "/api/revisions.list",
      "/api/*.info",
      "/api/users.*",
      "collections:read",
      "read",
      "write",
    ]);
  });

  it("should allow viewers to create an api key", async () => {
    const viewer = await buildViewer();

    const res = await server.post("/api/apiKeys.create", viewer, {
      body: {
        name: "My API Key",
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.name).toEqual("My API Key");
  });

  it("should not allow guests to create an api key", async () => {
    const guest = await buildGuestUser();

    const res = await server.post("/api/apiKeys.create", guest, {
      body: {
        name: "My API Key",
      },
    });

    expect(res.status).toEqual(403);
  });

  it("should require authentication", async () => {
    const res = await server.post("/api/apiKeys.create");
    expect(res.status).toEqual(401);
  });
});

describe("#apiKeys.list", () => {
  it("should return api keys of the specified user", async () => {
    const user = await buildUser();
    const admin = await buildAdmin({ teamId: user.teamId });
    await buildApiKey({ userId: user.id });

    const res = await server.post("/api/apiKeys.list", admin, {
      body: {
        userId: user.id,
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
  });

  it("should return api keys of the specified user for admin", async () => {
    const user = await buildUser();
    const admin = await buildAdmin({ teamId: user.teamId });
    await buildApiKey({ userId: user.id });
    await buildApiKey({ userId: admin.id });

    const res = await server.post("/api/apiKeys.list", admin, {
      body: {
        userId: admin.id,
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
  });

  it("should return api keys of all users for admin", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({ teamId: admin.teamId });
    await buildApiKey({ userId: admin.id });
    await buildApiKey({ userId: user.id });
    await buildApiKey();

    const res = await server.post("/api/apiKeys.list", admin);

    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(2);
  });

  it("should filter api keys by query", async () => {
    const admin = await buildAdmin();
    await buildApiKey({ userId: admin.id, name: "Production Key" });
    await buildApiKey({ userId: admin.id, name: "Staging Key" });
    await buildApiKey({ userId: admin.id, name: "Development Token" });

    const res = await server.post("/api/apiKeys.list", admin, {
      body: {
        query: "key",
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(2);
    expect(
      body.data.every((apiKey: { name: string }) =>
        apiKey.name.toLowerCase().includes("key")
      )
    ).toBe(true);
  });

  it("should filter api keys by query case-insensitively", async () => {
    const admin = await buildAdmin();
    await buildApiKey({ userId: admin.id, name: "Production Key" });
    await buildApiKey({ userId: admin.id, name: "Staging Key" });

    const res = await server.post("/api/apiKeys.list", admin, {
      body: {
        query: "PRODUCTION",
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
    expect(body.data[0].name).toEqual("Production Key");
  });

  it("should return empty array when query matches no api keys", async () => {
    const admin = await buildAdmin();
    await buildApiKey({ userId: admin.id, name: "Production Key" });

    const res = await server.post("/api/apiKeys.list", admin, {
      body: {
        query: "nonexistent",
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(0);
  });

  it("should return total matching the visible api keys", async () => {
    const admin = await buildAdmin();
    const user = await buildUser({ teamId: admin.teamId });
    await buildApiKey({ userId: user.id, name: "Example One" });
    await buildApiKey({ userId: user.id, name: "Example Two" });
    await buildApiKey({ userId: user.id, name: "Other" });
    await buildApiKey({ userId: admin.id, name: "Example Admin" });
    await buildApiKey({ name: "Example Elsewhere" });

    const list = async (actor: User, body: Record<string, unknown>) => {
      const res = await server.post("/api/apiKeys.list", actor, { body });
      expect(res.status).toEqual(200);
      return res.json();
    };

    const teamKeys = await list(admin, { limit: 1 });
    expect(teamKeys.data).toHaveLength(1);
    expect(teamKeys.pagination.total).toEqual(4);

    const ownKeys = await list(user, { limit: 1 });
    expect(ownKeys.pagination.total).toEqual(3);

    const userKeys = await list(admin, { limit: 1, userId: user.id });
    expect(userKeys.pagination.total).toEqual(3);

    const matchingKeys = await list(user, { limit: 1, query: "example" });
    expect(matchingKeys.pagination.total).toEqual(2);
  });

  it("should page through all api keys for client requests", async () => {
    const user = await buildUser();
    for (let i = 0; i < 3; i++) {
      await buildApiKey({ userId: user.id });
    }

    const list = async (offset: number) => {
      const res = await server.post("/api/apiKeys.list", user, {
        body: { limit: 2, offset },
        headers: { "x-client-version": "1" },
      });
      return res.json();
    };

    const first = await list(0);
    expect(first.data).toHaveLength(2);
    expect(first.pagination.total).toEqual(3);

    const last = await list(2);
    expect(last.data).toHaveLength(1);
    expect(last.pagination.total).toEqual(3);
  });

  it("should allow viewers to list their own api keys", async () => {
    const viewer = await buildViewer();
    await buildApiKey({ userId: viewer.id });

    const res = await server.post("/api/apiKeys.list", viewer, {
      body: {
        userId: viewer.id,
      },
    });
    const body = await res.json();

    expect(res.status).toEqual(200);
    expect(body.data.length).toEqual(1);
  });

  it("should require authentication", async () => {
    const res = await server.post("/api/apiKeys.list");
    expect(res.status).toEqual(401);
  });
});

describe("#apiKeys.delete", () => {
  it("should delete users api key", async () => {
    const user = await buildUser();
    const apiKey = await buildApiKey({
      name: "My API Key",
      userId: user.id,
    });

    const res = await server.post("/api/apiKeys.delete", user, {
      body: {
        id: apiKey.id,
      },
    });

    expect(res.status).toEqual(200);
  });

  it("should not allow deleting another user's api key", async () => {
    const user = await buildUser();
    const otherUser = await buildUser({ teamId: user.teamId });
    const apiKey = await buildApiKey({
      name: "Other User's API Key",
      userId: otherUser.id,
    });

    const res = await server.post("/api/apiKeys.delete", user, {
      body: {
        id: apiKey.id,
      },
    });
    expect(res.status).toEqual(403);
  });

  it("should allow admin to delete another user's api key", async () => {
    const user = await buildUser();
    const admin = await buildAdmin({ teamId: user.teamId });

    const apiKey = await buildApiKey({
      name: "User's API Key",
      userId: user.id,
    });

    const res = await server.post("/api/apiKeys.delete", admin, {
      body: {
        id: apiKey.id,
      },
    });

    expect(res.status).toEqual(200);
  });

  it("should allow viewers to delete their own api key", async () => {
    const viewer = await buildViewer();
    const apiKey = await buildApiKey({ userId: viewer.id });

    const res = await server.post("/api/apiKeys.delete", viewer, {
      body: {
        id: apiKey.id,
      },
    });

    expect(res.status).toEqual(200);
  });

  it("should require authentication", async () => {
    const res = await server.post("/api/apiKeys.delete");
    expect(res.status).toEqual(401);
  });
});
