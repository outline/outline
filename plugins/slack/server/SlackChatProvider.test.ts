import { randomUUID } from "node:crypto";
import { http, HttpResponse } from "msw";
import { randomString } from "@shared/random";
import {
  CommentingAccess,
  DocumentPermission,
  IntegrationService,
  IntegrationType,
  TeamPreference,
  UserRole,
} from "@shared/types";
import type { Document, User } from "@server/models";
import {
  Integration,
  IntegrationAuthentication,
  SearchQuery,
  UserMembership,
} from "@server/models";
import { SearchQuerySource } from "@server/models/SearchQuery";
import {
  buildCollection,
  buildComment,
  buildDocument,
  buildIntegration,
  buildTeam,
  buildUser,
} from "@server/test/factories";
import { server as mswServer } from "@server/test/msw";
import { getTestServer } from "@server/test/support";
import env from "./env";
import { SlackChatProvider } from "./SlackChatProvider";
import * as Slack from "./slack";

const server = getTestServer();

beforeEach(() => {
  vi.spyOn(Slack, "post").mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("#hooks.unfurl", () => {
  const buildSlackIntegration = async (
    user: User,
    type: IntegrationType,
    scopes: string[],
    createdAt?: Date
  ) => {
    const authentication = await IntegrationAuthentication.create({
      service: IntegrationService.Slack,
      userId: user.id,
      teamId: user.teamId,
      token: randomString(32),
      scopes,
    });
    const integration = await buildIntegration({
      teamId: user.teamId,
      userId: user.id,
      type,
      authenticationId: authentication.id,
      createdAt,
      // A real install stores the Slack workspace that it was installed in.
      settings: {
        serviceTeamId: user.team.authenticationProviders[0].providerId,
      },
    });
    return { integration, authentication };
  };

  const buildCommandIntegration = (user: User, createdAt?: Date) =>
    buildSlackIntegration(
      user,
      IntegrationType.Command,
      ["commands", "links:read", "links:write"],
      createdAt
    );

  const buildPostIntegration = (user: User) =>
    buildSlackIntegration(user, IntegrationType.Post, ["incoming-webhook"]);

  const unfurl = (user: User, document: Document, url = document.url) =>
    server.post("/api/hooks.unfurl", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        team_id: user.team.authenticationProviders[0].providerId,
        api_app_id: `A${randomString(8)}`,
        event: {
          type: "link_shared",
          channel: `C${randomString(8)}`,
          user: user.authentications[0].providerId,
          message_ts: randomString(12),
          links: [
            {
              domain: "getoutline.com",
              url,
            },
          ],
        },
      },
    });

  it("should return documents with matching SSO user", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    const { authentication } = await buildCommandIntegration(user);

    const res = await unfurl(user, document);
    expect(res.status).toEqual(200);
    expect(Slack.post).toHaveBeenCalledWith(
      "chat.unfurl",
      expect.objectContaining({
        token: authentication.token,
        unfurls: {
          [document.url]: expect.objectContaining({ title: document.title }),
        },
      })
    );
  });

  it("should not unfurl for a suspended user", async () => {
    const user = await buildUser({ suspendedAt: new Date() });
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    await buildCommandIntegration(user);

    await unfurl(user, document);
    expect(Slack.post).not.toHaveBeenCalled();
  });

  it("should use the command token when a post integration exists", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    await buildPostIntegration(user);
    const { authentication } = await buildCommandIntegration(user);
    await buildPostIntegration(user);

    const res = await unfurl(user, document);
    expect(res.status).toEqual(200);
    expect(Slack.post).toHaveBeenCalledTimes(1);
    expect(Slack.post).toHaveBeenCalledWith(
      "chat.unfurl",
      expect.objectContaining({ token: authentication.token })
    );
  });

  it("should use the newest command integration", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    const { authentication } = await buildCommandIntegration(
      user,
      new Date("2026-02-01T00:00:00Z")
    );
    await buildCommandIntegration(user, new Date("2026-01-01T00:00:00Z"));

    const res = await unfurl(user, document);
    expect(res.status).toEqual(200);
    expect(Slack.post).toHaveBeenCalledWith(
      "chat.unfurl",
      expect.objectContaining({ token: authentication.token })
    );
  });

  it("should not unfurl with only a post integration", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    await buildPostIntegration(user);

    await unfurl(user, document);
    expect(Slack.post).not.toHaveBeenCalled();
  });

  it("should not unfurl when the command integration is deleted", async () => {
    const user = await buildUser();
    const document = await buildDocument({
      userId: user.id,
      teamId: user.teamId,
    });
    const { integration } = await buildCommandIntegration(user);
    await integration.destroy();

    await unfurl(user, document);
    expect(Slack.post).not.toHaveBeenCalled();
  });

  describe("comment links", () => {
    const setup = async ({
      commenting = CommentingAccess.Members,
      role = UserRole.Member,
    }: { commenting?: CommentingAccess; role?: UserRole } = {}) => {
      const team = await buildTeam();
      team.setPreference(TeamPreference.Commenting, commenting);
      await team.save();

      const user = await buildUser({ teamId: team.id, role });
      const author = await buildUser({ teamId: team.id });
      const collection = await buildCollection({
        teamId: team.id,
        userId: author.id,
        permission: null,
      });
      const document = await buildDocument({
        teamId: team.id,
        userId: author.id,
        collectionId: collection.id,
      });
      const comment = await buildComment({
        userId: author.id,
        documentId: document.id,
      });
      await buildCommandIntegration(author);

      return { user, author, collection, document, comment };
    };

    const addToDocument = (user: User, author: User, document: Document) =>
      UserMembership.create({
        userId: user.id,
        documentId: document.id,
        createdById: author.id,
        permission: DocumentPermission.Read,
      });

    const expectUnfurls = (unfurls: Record<string, unknown>) =>
      expect(Slack.post).toHaveBeenCalledWith(
        "chat.unfurl",
        expect.objectContaining({ unfurls })
      );

    it.each([UserRole.Member, UserRole.Guest])(
      "should return the comment for a %s when commenting is enabled",
      async (role) => {
        const { user, author, document, comment } = await setup({ role });
        await addToDocument(user, author, document);
        const url = `${document.url}?commentId=${comment.id}`;

        const res = await unfurl(user, document, url);
        expect(res.status).toEqual(200);
        expectUnfurls({
          [url]: {
            title: `Comment by ${author.name} on “${document.title}”`,
            text: comment.toPlainText(),
          },
        });
      }
    );

    it.each([UserRole.Member, UserRole.Guest])(
      "should not return the comment for a %s when commenting is disabled",
      async (role) => {
        const { user, author, document, comment } = await setup({
          commenting: CommentingAccess.None,
          role,
        });
        await addToDocument(user, author, document);

        const res = await unfurl(
          user,
          document,
          `${document.url}?commentId=${comment.id}`
        );
        expect(res.status).toEqual(200);
        expectUnfurls({});
      }
    );

    it("should return the document when commenting is disabled", async () => {
      const { user, author, document } = await setup({
        commenting: CommentingAccess.None,
      });
      await addToDocument(user, author, document);

      const res = await unfurl(user, document);
      expect(res.status).toEqual(200);
      expectUnfurls({
        [document.url]: expect.objectContaining({ title: document.title }),
      });
    });

    it("should not return the comment without access to the document", async () => {
      const { user, document, comment } = await setup();

      const res = await unfurl(
        user,
        document,
        `${document.url}?commentId=${comment.id}`
      );
      expect(res.status).toEqual(200);
      expectUnfurls({});
    });

    it("should not return a missing comment", async () => {
      const { user, author, document } = await setup();
      await addToDocument(user, author, document);

      const res = await unfurl(
        user,
        document,
        `${document.url}?commentId=${randomUUID()}`
      );
      expect(res.status).toEqual(200);
      expectUnfurls({});
    });

    it("should not return a deleted comment", async () => {
      const { user, author, document, comment } = await setup();
      await addToDocument(user, author, document);
      await comment.destroy();

      const res = await unfurl(
        user,
        document,
        `${document.url}?commentId=${comment.id}`
      );
      expect(res.status).toEqual(200);
      expectUnfurls({});
    });

    it("should not return a comment from another document", async () => {
      const { user, author, collection, document } = await setup();
      await addToDocument(user, author, document);
      const otherDocument = await buildDocument({
        teamId: author.teamId,
        userId: author.id,
        collectionId: collection.id,
      });
      const comment = await buildComment({
        userId: author.id,
        documentId: otherDocument.id,
      });

      const res = await unfurl(
        user,
        document,
        `${document.url}?commentId=${comment.id}`
      );
      expect(res.status).toEqual(200);
      expectUnfurls({});
    });
  });
});

describe("#hooks.slack", () => {
  it("should return no matches", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "dsfkndfskndsfkn",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.attachments).toEqual(undefined);
  });

  it("should return search results with summary if query is in title", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const document = await buildDocument({
      title: "This title contains a search term",
      userId: user.id,
      teamId: user.teamId,
    });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "contains",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.attachments.length).toEqual(1);
    expect(body.attachments[0].title).toEqual(document.title);
    expect(body.attachments[0].text).toEqual(document.getSummary());
  });

  it("should return search results if query is regex-like", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    await buildDocument({
      title: "This title contains a search term",
      userId: user.id,
      teamId: user.teamId,
    });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "*contains",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.attachments.length).toEqual(1);
  });

  it("should return search results with snippet if query is in text", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const document = await buildDocument({
      text: "This title contains a search term",
      userId: user.id,
      teamId: user.teamId,
    });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "contains",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.attachments.length).toEqual(1);
    expect(body.attachments[0].title).toEqual(document.title);
    expect(body.attachments[0].text).toContain(
      "This title *contains* a search"
    );
  });

  it("should save search term, hits and source", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "contains",
      },
    });

    const searchQuery = await SearchQuery.findAll({
      where: {
        teamId: team.id,
        query: "contains",
      },
    });
    expect(searchQuery.length).toBe(1);
    expect(searchQuery[0].results).toBe(0);
    expect(searchQuery[0].source).toBe("slack");
  });

  it("should respond with help content for help keyword", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "help",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.text.includes("How to use")).toEqual(true);
  });

  it("should respond with help content for no keyword", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.text.includes("How to use")).toEqual(true);
  });

  it("should return message for unknown user", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    // unpublished document will not be returned
    await buildDocument({
      text: "This title contains a search term",
      userId: user.id,
      teamId: user.teamId,
      publishedAt: null,
    });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: "unknown-slack-user-id",
        team_id: team.authenticationProviders[0].providerId,
        text: "contains",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);

    expect(body.response_type).toEqual("ephemeral");
    expect(body.blocks.length).toEqual(1);
    expect(body.blocks[0].text.text).toContain(
      "It looks like you haven’t linked your Outline account to Slack yet"
    );
  });

  it("should not return search results for a suspended user", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id, suspendedAt: new Date() });
    const document = await buildDocument({
      title: "This title contains a search term",
      userId: user.id,
      teamId: user.teamId,
    });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "contains",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.response_type).toEqual("ephemeral");
    expect(body.attachments).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(document.title);
  });

  it("should not match a suspended linked account", async () => {
    const user = await buildUser({ suspendedAt: new Date() });
    const slack = {
      serviceTeamId: randomString(8),
      serviceUserId: randomString(8),
    };
    await Integration.create<Integration<IntegrationType.LinkedAccount>>({
      service: IntegrationService.Slack,
      type: IntegrationType.LinkedAccount,
      teamId: user.teamId,
      userId: user.id,
      settings: { slack },
    });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: env.SLACK_VERIFICATION_TOKEN,
        user_id: slack.serviceUserId,
        team_id: slack.serviceTeamId,
        text: "contains",
      },
    });
    const body = await res.json();
    expect(body.blocks[0].text.text).toContain("haven’t linked");
  });

  it("should error if incorrect verification token", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const res = await server.post("/api/hooks.slack", {
      body: {
        token: "wrong-verification-token",
        user_id: user.authentications[0].providerId,
        team_id: team.authenticationProviders[0].providerId,
        text: "Welcome",
      },
    });
    expect(res.status).toEqual(401);
  });
});

describe("#hooks.interactive", () => {
  it("should respond with replacement message", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const document = await buildDocument({
      title: "This title contains a search term",
      userId: user.id,
      teamId: user.teamId,
    });
    const payload = JSON.stringify({
      type: "message_action",
      token: env.SLACK_VERIFICATION_TOKEN,
      user: {
        id: user.authentications[0].providerId,
      },
      team: {
        id: team.authenticationProviders[0].providerId,
      },
      callback_id: document.id,
    });
    const res = await server.post("/api/hooks.interactive", {
      body: {
        payload,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.response_type).toEqual("in_channel");
    expect(body.attachments.length).toEqual(1);
    expect(body.attachments[0].title).toEqual(document.title);
  });

  it("should respond with replacement message if unknown user", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const document = await buildDocument({
      title: "This title contains a search term",
      userId: user.id,
      teamId: user.teamId,
    });
    const payload = JSON.stringify({
      type: "message_action",
      token: env.SLACK_VERIFICATION_TOKEN,
      user: {
        id: "unknown-slack-user-id",
      },
      team: {
        id: team.authenticationProviders[0].providerId,
      },
      callback_id: document.id,
    });
    const res = await server.post("/api/hooks.interactive", {
      body: {
        payload,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.response_type).toEqual("ephemeral");
    expect(body.blocks.length).toBeGreaterThan(0);
    expect(body.attachments).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(document.title);
  });

  it("should not post a document for a suspended user", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id, suspendedAt: new Date() });
    const document = await buildDocument({
      title: "This title contains a search term",
      userId: user.id,
      teamId: user.teamId,
    });
    const payload = JSON.stringify({
      type: "message_action",
      token: env.SLACK_VERIFICATION_TOKEN,
      user: {
        id: user.authentications[0].providerId,
      },
      team: {
        id: team.authenticationProviders[0].providerId,
      },
      callback_id: document.id,
    });
    const res = await server.post("/api/hooks.interactive", {
      body: {
        payload,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.response_type).toEqual("ephemeral");
    expect(body.attachments).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(document.title);
  });

  it("should not post a document from another team", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const document = await buildDocument({
      title: "Secret document from another team",
    });
    const payload = JSON.stringify({
      type: "message_action",
      token: env.SLACK_VERIFICATION_TOKEN,
      user: {
        id: user.authentications[0].providerId,
      },
      team: {
        id: team.authenticationProviders[0].providerId,
      },
      callback_id: document.id,
    });
    const res = await server.post("/api/hooks.interactive", {
      body: {
        payload,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.response_type).toEqual("ephemeral");
    expect(body.replace_original).toEqual(false);
    expect(body.attachments).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(document.title);
  });

  it("should not post a document in a collection the user cannot access", async () => {
    const team = await buildTeam();
    const owner = await buildUser({ teamId: team.id });
    const user = await buildUser({ teamId: team.id });
    const collection = await buildCollection({
      teamId: team.id,
      userId: owner.id,
      permission: null,
    });
    const document = await buildDocument({
      title: "Secret document in a private collection",
      userId: owner.id,
      teamId: team.id,
      collectionId: collection.id,
    });
    const payload = JSON.stringify({
      type: "message_action",
      token: env.SLACK_VERIFICATION_TOKEN,
      user: {
        id: user.authentications[0].providerId,
      },
      team: {
        id: team.authenticationProviders[0].providerId,
      },
      callback_id: document.id,
    });
    const res = await server.post("/api/hooks.interactive", {
      body: {
        payload,
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.response_type).toEqual("ephemeral");
    expect(body.replace_original).toEqual(false);
    expect(body.attachments).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(document.title);
  });

  it("should error if payload has no user or team", async () => {
    const document = await buildDocument();
    const payload = JSON.stringify({
      type: "message_action",
      token: env.SLACK_VERIFICATION_TOKEN,
      callback_id: document.id,
    });
    const res = await server.post("/api/hooks.interactive", {
      body: {
        payload,
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should error if incorrect verification token", async () => {
    const user = await buildUser();
    const payload = JSON.stringify({
      type: "message_action",
      token: "wrong-verification-token",
      user: {
        id: user.authentications[0].providerId,
        name: user.name,
      },
      callback_id: "doesnt-matter",
    });
    const res = await server.post("/api/hooks.interactive", {
      body: {
        payload,
      },
    });
    expect(res.status).toEqual(401);
  });
});

describe("#hooks.interactive block actions", () => {
  it("should post the answer through the response URL", async () => {
    const team = await buildTeam();
    const user = await buildUser({ teamId: team.id });
    const searchQuery = await SearchQuery.create({
      userId: user.id,
      teamId: team.id,
      source: SearchQuerySource.Slack,
      query: "what is this?",
      answer: "It is **this**",
      results: 1,
    });
    const responseUrl = "https://hooks.slack.com/actions/test";
    const bodies: Record<string, unknown>[] = [];
    mswServer.use(
      http.post(responseUrl, async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.text("ok");
      })
    );

    const payload = JSON.stringify({
      type: "block_actions",
      token: env.SLACK_VERIFICATION_TOKEN,
      user: { id: user.authentications[0].providerId },
      team: { id: team.authenticationProviders[0].providerId },
      actions: [{ action_id: "post_answer_to_channel", value: searchQuery.id }],
      response_url: responseUrl,
    });
    const res = await server.post("/api/hooks.interactive", {
      body: { payload },
    });

    expect(res.status).toEqual(200);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({
      response_type: "in_channel",
      replace_original: false,
      text: "It is *this*",
    });
    expect(bodies[1]).toEqual({ delete_original: true });
  });
});

describe("#postMessage", () => {
  const post = (status: number) => {
    const url = "https://hooks.slack.com/services/T0/B0/postMessage";
    const integration = Integration.build<Integration<IntegrationType.Post>>({
      service: IntegrationService.Slack,
      type: IntegrationType.Post,
      settings: { url, channel: "general", channelId: "C0" },
    });
    mswServer.use(http.post(url, () => new HttpResponse(null, { status })));

    return new SlackChatProvider().postMessage(integration, {
      text: "Hello",
      visibility: "conversation",
      cards: [],
    });
  };

  it("should return true when the message is posted", async () => {
    await expect(post(200)).resolves.toEqual(true);
  });

  it.each([404, 410])(
    "should return false when the webhook responds with %i",
    async (status) => {
      await expect(post(status)).resolves.toEqual(false);
    }
  );

  it.each([429, 500])(
    "should reject when the webhook responds with %i, so that the queue retries",
    async (status) => {
      await expect(post(status)).rejects.toThrow(`status ${status}`);
    }
  );
});
