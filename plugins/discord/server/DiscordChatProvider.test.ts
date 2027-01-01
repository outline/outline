import crypto from "node:crypto";
import { http, HttpResponse } from "msw";
import { randomString } from "@shared/random";
import { IntegrationService, IntegrationType } from "@shared/types";
import { ChatService } from "@server/chat/ChatService";
import type { ChatEvent } from "@server/chat/types";
import { createContext } from "@server/context";
import { Integration, IntegrationAuthentication } from "@server/models";
import type { Team, User } from "@server/models";
import { buildDocument, buildTeam, buildUser } from "@server/test/factories";
import { server as mswServer } from "@server/test/msw";
import { getTestServer } from "@server/test/support";
import type { Context } from "@server/types";
import {
  DiscordChatProvider,
  type DiscordReplyTarget,
} from "./DiscordChatProvider";
import env from "./env";

// Starts the app, which loads translations.
getTestServer();

const apiUrl = "https://discord.com/api/v10";
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const provider = new DiscordChatProvider();

/** Builds a request context for an interaction, signed by Discord. */
const interaction = (
  body: Record<string, unknown>,
  { signature }: { signature?: string } = {}
): Context => {
  const rawBody = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = {
    "x-signature-timestamp": timestamp,
    "x-signature-ed25519":
      signature ??
      crypto
        .sign(null, Buffer.from(timestamp + rawBody), privateKey)
        .toString("hex"),
  };

  const ctx = createContext({ ip: "127.0.0.1" });
  return {
    ...ctx,
    request: {
      body,
      rawBody,
      get: (name: string) => headers[name.toLowerCase()] ?? "",
    },
  } as unknown as Context;
};

const command = (guildId: string, userId: string, query?: string) => ({
  type: 2,
  application_id: "app-1",
  token: "interaction-token",
  guild_id: guildId,
  member: { user: { id: userId } },
  data: {
    name: "outline",
    options: query === undefined ? [] : [{ name: "query", value: query }],
  },
});

/** Installs the command in a server, and links a Discord user to a user. */
const install = async (team: Team, user: User, guildId: string) => {
  const authentication = await IntegrationAuthentication.create({
    service: IntegrationService.Discord,
    userId: user.id,
    teamId: team.id,
    token: randomString(32),
  });
  await Integration.create<Integration<IntegrationType.Command>>({
    service: IntegrationService.Discord,
    type: IntegrationType.Command,
    userId: user.id,
    teamId: team.id,
    authenticationId: authentication.id,
    settings: { serviceTeamId: guildId },
  });
};

const link = async (user: User, discordUserId: string) => {
  await Integration.create<Integration<IntegrationType.LinkedAccount>>({
    service: IntegrationService.Discord,
    type: IntegrationType.LinkedAccount,
    userId: user.id,
    teamId: user.teamId,
    settings: {
      discord: {
        serviceTeamId: DiscordChatProvider.userTeamId,
        serviceUserId: discordUserId,
      },
    },
  });
};

beforeAll(() => {
  env.DISCORD_CLIENT_ID = "app-1";
  env.DISCORD_CLIENT_SECRET = "secret";
  env.DISCORD_PUBLIC_KEY = publicKey
    .export({ format: "der", type: "spki" })
    .subarray(12)
    .toString("hex");
});

afterAll(() => {
  env.DISCORD_CLIENT_ID = undefined;
  env.DISCORD_CLIENT_SECRET = undefined;
  env.DISCORD_PUBLIC_KEY = undefined;
});

describe("DiscordChatProvider", () => {
  describe("parseRequest", () => {
    it("should reject a request with an invalid signature", async () => {
      const ctx = interaction(
        { type: 1, application_id: "app-1", token: "t" },
        { signature: "00".repeat(64) }
      );

      await expect(provider.parseRequest(ctx)).rejects.toMatchObject({
        status: 401,
      });
    });

    it("should reject a request with a changed body", async () => {
      const ctx = interaction(command("guild-1", "user-1", "a"));
      ctx.request.rawBody = JSON.stringify(command("guild-1", "user-2", "a"));

      await expect(provider.parseRequest(ctx)).rejects.toMatchObject({
        status: 401,
      });
    });

    it("should answer a ping", async () => {
      const request = await provider.parseRequest(
        interaction({ type: 1, application_id: "app-1", token: "t" })
      );

      expect(request).toEqual({ type: "handshake", body: { type: 1 } });
    });

    it("should parse a command", async () => {
      const request = await provider.parseRequest(
        interaction(command("guild-1", "user-1", "roadmap"))
      );

      expect(request).toEqual({
        type: "command",
        installation: { serviceTeamId: "guild-1" },
        actor: {
          serviceTeamId: DiscordChatProvider.userTeamId,
          serviceUserId: "user-1",
        },
        replyTarget: { applicationId: "app-1", token: "interaction-token" },
        text: "roadmap",
      });
    });

    it("should parse a command without a query", async () => {
      const request = await provider.parseRequest(
        interaction(command("guild-1", "user-1"))
      );

      expect(request).toMatchObject({ type: "command", text: "" });
    });

    it("should parse a select menu", async () => {
      const request = await provider.parseRequest(
        interaction({
          type: 3,
          application_id: "app-1",
          token: "t",
          guild_id: "guild-1",
          member: { user: { id: "user-1" } },
          data: { custom_id: "postDocument", values: ["doc-1"] },
        })
      );

      expect(request).toMatchObject({
        type: "action",
        action: "postDocument",
        value: "doc-1",
      });
    });

    it("should reject an interaction outside a server", async () => {
      const ctx = interaction({
        ...command("guild-1", "user-1", "a"),
        guild_id: undefined,
        member: undefined,
        user: { id: "user-1" },
      });

      await expect(provider.parseRequest(ctx)).rejects.toMatchObject({
        status: 400,
      });
    });
  });

  describe("command", () => {
    const handle = async (ctx: Context) => {
      const request = await provider.parseRequest(ctx);
      if (request.type === "handshake") {
        throw new Error("Unexpected handshake");
      }
      const event: ChatEvent<DiscordReplyTarget> = request;
      const result = await ChatService.handle(ctx, provider, event);
      await provider.respond(ctx, event, result);
      return ctx.body;
    };

    it("should search with a linked account", async () => {
      const guildId = randomString(16);
      const discordUserId = randomString(16);
      const team = await buildTeam();
      const user = await buildUser({ teamId: team.id });
      await install(team, user, guildId);
      await link(user, discordUserId);
      const document = await buildDocument({
        userId: user.id,
        teamId: team.id,
        title: "Quarterly roadmap",
      });

      const body = await handle(
        interaction(command(guildId, discordUserId, "roadmap"))
      );

      expect(body).toMatchObject({
        type: 4,
        data: {
          flags: 64,
          allowed_mentions: { parse: [] },
          embeds: [
            {
              title: "Quarterly roadmap",
              url: `${team.url}${document.url}`,
            },
          ],
          components: [
            {
              type: 1,
              components: [
                {
                  type: 3,
                  custom_id: "postDocument",
                  options: [{ value: document.id }],
                },
              ],
            },
          ],
        },
      });
    });

    it("should ask a user without a linked account to link it", async () => {
      const guildId = randomString(16);
      const team = await buildTeam();
      const user = await buildUser({ teamId: team.id });
      await install(team, user, guildId);

      const body = await handle(
        interaction(command(guildId, randomString(16), "roadmap"))
      );

      expect(body).toMatchObject({
        type: 4,
        data: {
          flags: 64,
          content: expect.stringContaining("/settings/integrations/discord"),
        },
      });
    });

    it("should post a document to the channel", async () => {
      const guildId = randomString(16);
      const discordUserId = randomString(16);
      const team = await buildTeam();
      const user = await buildUser({ teamId: team.id });
      await install(team, user, guildId);
      await link(user, discordUserId);
      const document = await buildDocument({
        userId: user.id,
        teamId: team.id,
      });

      const body = await handle(
        interaction({
          type: 3,
          application_id: "app-1",
          token: "t",
          guild_id: guildId,
          member: { user: { id: discordUserId } },
          data: { custom_id: "postDocument", values: [document.id] },
        })
      );

      expect(body).toMatchObject({
        type: 4,
        data: { embeds: [{ title: document.title }] },
      });
      expect(body).not.toHaveProperty("data.flags", 64);
    });
  });

  describe("reply", () => {
    it("should edit the deferred response", async () => {
      let payload: unknown;
      mswServer.use(
        http.patch(
          `${apiUrl}/webhooks/app-1/token-1/messages/@original`,
          async ({ request }) => {
            payload = await request.json();
            return HttpResponse.json({});
          }
        )
      );

      await provider.reply(
        { applicationId: "app-1", token: "token-1" },
        { text: "Answer", visibility: "ephemeral", cards: [] }
      );

      expect(payload).toEqual({
        content: "Answer",
        allowed_mentions: { parse: [] },
      });
    });
  });

  describe("exchangeCode", () => {
    const mockUser = () =>
      http.get(`${apiUrl}/users/@me`, () => HttpResponse.json({ id: "u-1" }));

    it("should register the command when added to a server", async () => {
      let command: unknown;
      mswServer.use(
        mockUser(),
        http.post(`${apiUrl}/oauth2/token`, async ({ request }) => {
          const form = new URLSearchParams(await request.text());
          return HttpResponse.json(
            form.get("grant_type") === "client_credentials"
              ? { access_token: "app-token" }
              : {
                  access_token: "user-token",
                  scope: "identify applications.commands bot",
                  guild: { id: "guild-1" },
                }
          );
        }),
        http.post(
          `${apiUrl}/applications/app-1/commands`,
          async ({ request }) => {
            expect(request.headers.get("authorization")).toEqual(
              "Bearer app-token"
            );
            command = await request.json();
            return HttpResponse.json({});
          }
        )
      );

      const result = await provider.exchangeCode("code", "https://a.com/cb");

      expect(result).toEqual({
        token: "user-token",
        scopes: ["identify", "applications.commands", "bot"],
        serviceTeamId: "guild-1",
        serviceUserId: "u-1",
        channel: undefined,
      });
      expect(command).toMatchObject({ name: "outline" });
    });

    it("should return the channel of an incoming webhook", async () => {
      mswServer.use(
        mockUser(),
        http.post(`${apiUrl}/oauth2/token`, () =>
          HttpResponse.json({
            access_token: "user-token",
            scope: "identify webhook.incoming",
            webhook: {
              url: "https://discord.com/api/webhooks/1/abc",
              channel_id: "channel-1",
              guild_id: "guild-1",
            },
          })
        )
      );

      const result = await provider.exchangeCode("code", "https://a.com/cb");

      expect(result.channel).toEqual({
        id: "channel-1",
        name: "channel-1",
        webhookUrl: "https://discord.com/api/webhooks/1/abc",
      });
    });

    it("should link a user to the shared Discord workspace", async () => {
      mswServer.use(
        mockUser(),
        http.post(`${apiUrl}/oauth2/token`, () =>
          HttpResponse.json({ access_token: "user-token", scope: "identify" })
        )
      );

      const result = await provider.exchangeCode("code", "https://a.com/cb");

      expect(result).toMatchObject({
        serviceTeamId: DiscordChatProvider.userTeamId,
        serviceUserId: "u-1",
      });
    });
  });
});
