import crypto from "node:crypto";
import { IntegrationService, type IntegrationType } from "@shared/types";
import { toError } from "@shared/utils/error";
import { Second } from "@shared/utils/time";
import { BaseChatProvider } from "@server/chat/BaseChatProvider";
import type {
  ChatCapabilities,
  ChatEvent,
  ChatInstall,
  ChatMessage,
  ChatRequest,
  ChatResult,
} from "@server/chat/types";
import {
  AuthenticationError,
  InvalidRequestError,
  ValidationError,
} from "@server/errors";
import Logger from "@server/logging/Logger";
import { validateRequest } from "@server/middlewares/validate";
import type { Integration } from "@server/models";
import { SearchQuerySource } from "@server/models/SearchQuery";
import type { Context } from "@server/types";
import fetch from "@server/utils/fetch";
import config from "../plugin.json";
import { DiscordMessageHelper } from "./DiscordMessageHelper";
import env from "./env";
import * as T from "./schema";

/** The data needed to reply to a Discord interaction. */
export interface DiscordReplyTarget {
  /** The ID of the application that received the interaction. */
  applicationId: string;
  /** The interaction token, valid for 15 minutes. */
  token: string;
}

/** The interaction response types that Outline sends. */
const ResponseType = {
  Pong: 1,
  ChannelMessage: 4,
  DeferredChannelMessage: 5,
  DeferredUpdateMessage: 6,
} as const;

/** The DER prefix of an Ed25519 public key in SPKI format. */
const ed25519SpkiPrefix = Buffer.from("302a300506032b6570032100", "hex");

const apiUrl = "https://discord.com/api/v10";

/**
 * Connects Discord to the shared chat logic. Discord sends commands and
 * component clicks to one interactions endpoint, signed with Ed25519.
 */
export class DiscordChatProvider extends BaseChatProvider<DiscordReplyTarget> {
  /** The command that is registered with Discord. */
  public static readonly command = {
    name: "outline",
    description: "Search your knowledge base",
    type: 1,
    options: [
      {
        name: "query",
        description: "The words to search for, or help",
        type: 3,
        required: false,
      },
    ],
    // Server installs only, in servers only.
    integration_types: [0],
    contexts: [0],
  };

  /**
   * Discord user IDs are global, but chat accounts are scoped to a
   * workspace. All Discord users share this workspace ID.
   */
  public static readonly userTeamId = "discord";

  public readonly service = IntegrationService.Discord;

  public readonly name = "Discord";

  public readonly searchSource = SearchQuerySource.Discord;

  public readonly authProviderName = config.id;

  public readonly capabilities: ChatCapabilities = {
    messageActions: true,
  };

  public readonly webhookPaths = ["discord.webhooks"];

  public async parseRequest(
    ctx: Context
  ): Promise<ChatRequest<DiscordReplyTarget>> {
    this.verifySignature(ctx);

    const { body } = validateRequest(T.InteractionSchema, ctx);

    if (body.type === T.InteractionType.Ping) {
      return { type: "handshake", body: { type: ResponseType.Pong } };
    }

    const serviceUserId = body.member?.user.id ?? body.user?.id;
    if (!body.guild_id || !serviceUserId) {
      throw ValidationError("Interaction must be sent from a server");
    }

    const base = {
      installation: { serviceTeamId: body.guild_id },
      actor: {
        serviceTeamId: DiscordChatProvider.userTeamId,
        serviceUserId,
      },
      replyTarget: { applicationId: body.application_id, token: body.token },
    };

    switch (body.type) {
      case T.InteractionType.ApplicationCommand: {
        if (body.data?.name !== DiscordChatProvider.command.name) {
          throw InvalidRequestError("Unknown command");
        }
        const query = body.data.options?.find(
          (option) => option.name === "query"
        )?.value;

        return {
          ...base,
          type: "command",
          text: typeof query === "string" ? query : "",
        };
      }

      case T.InteractionType.MessageComponent: {
        const parsed = body.data?.custom_id
          ? DiscordMessageHelper.actionFromComponent(
              body.data.custom_id,
              body.data.values
            )
          : undefined;
        if (!parsed) {
          throw InvalidRequestError("Invalid custom_id");
        }

        return { ...base, type: "action", ...parsed };
      }

      default:
        throw InvalidRequestError(`Unsupported interaction type ${body.type}`);
    }
  }

  public async respond(
    ctx: Context,
    event: ChatEvent<DiscordReplyTarget>,
    result: ChatResult
  ): Promise<void> {
    switch (result.type) {
      case "message":
        ctx.body = {
          type: ResponseType.ChannelMessage,
          data: DiscordMessageHelper.toPayload(result.message),
        };
        return;

      case "deferred":
        // Discord shows its own loading state, so only the visibility is kept.
        ctx.body = {
          type: ResponseType.DeferredChannelMessage,
          data: {
            flags: DiscordMessageHelper.toPayload(result.message).flags,
          },
        };
        return;

      default:
        if (event.type === "action") {
          ctx.body = { type: ResponseType.DeferredUpdateMessage };
          return;
        }
        ctx.status = 204;
    }
  }

  public async reply(
    target: DiscordReplyTarget,
    message: ChatMessage
  ): Promise<void> {
    const { flags: _flags, ...payload } =
      DiscordMessageHelper.toPayload(message);

    await this.request(
      "PATCH",
      `${apiUrl}/webhooks/${target.applicationId}/${target.token}/messages/@original`,
      { body: payload }
    );
  }

  public async exchangeCode(
    code: string,
    redirectUri: string
  ): Promise<ChatInstall> {
    const token = T.OAuthTokenSchema.parse(
      await this.request("POST", `${apiUrl}/oauth2/token`, {
        form: {
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
        },
        basicAuth: true,
      })
    );
    const user = T.CurrentUserSchema.parse(
      await this.request("GET", `${apiUrl}/users/@me`, {
        bearer: token.access_token,
      })
    );

    const serviceTeamId = token.guild?.id ?? token.webhook?.guild_id;
    if (token.guild) {
      await this.registerCommand();
    }

    return {
      token: token.access_token,
      scopes: token.scope.split(" "),
      serviceTeamId: serviceTeamId ?? DiscordChatProvider.userTeamId,
      serviceUserId: user.id,
      channel: token.webhook
        ? {
            id: token.webhook.channel_id,
            name: await this.channelName(token.webhook.channel_id),
            webhookUrl: token.webhook.url,
          }
        : undefined,
    };
  }

  public async postMessage(
    integration: Integration<IntegrationType.Post>,
    message: ChatMessage
  ): Promise<void> {
    const { flags: _flags, ...payload } = DiscordMessageHelper.toPayload(
      message,
      { components: false }
    );

    await this.request("POST", integration.settings.url, { body: payload });
  }

  /**
   * Creates or updates the /outline command. Discord matches commands by
   * name, so this is safe to repeat.
   */
  private async registerCommand() {
    const credentials = T.ClientCredentialsSchema.parse(
      await this.request("POST", `${apiUrl}/oauth2/token`, {
        form: {
          grant_type: "client_credentials",
          scope: "applications.commands.update",
        },
        basicAuth: true,
      })
    );

    await this.request(
      "POST",
      `${apiUrl}/applications/${env.DISCORD_CLIENT_ID}/commands`,
      { bearer: credentials.access_token, body: DiscordChatProvider.command }
    );
  }

  /**
   * Returns the name of a channel, or the channel ID if the name cannot be
   * read. Reading channels needs a bot token.
   */
  private async channelName(channelId: string) {
    if (!env.DISCORD_BOT_TOKEN) {
      return channelId;
    }

    try {
      const channel = T.ChannelSchema.parse(
        await this.request("GET", `${apiUrl}/channels/${channelId}`, {
          bot: env.DISCORD_BOT_TOKEN,
        })
      );
      return channel.name ?? channelId;
    } catch (err) {
      Logger.warn("Failed to read Discord channel", {
        channelId,
        error: toError(err).message,
      });
      return channelId;
    }
  }

  private verifySignature(ctx: Context) {
    if (!env.DISCORD_PUBLIC_KEY) {
      throw AuthenticationError(
        "DISCORD_PUBLIC_KEY is not present in environment"
      );
    }

    const signature = ctx.request.get("x-signature-ed25519");
    const timestamp = ctx.request.get("x-signature-timestamp");
    const { rawBody } = ctx.request;
    if (!signature || !timestamp || rawBody === undefined) {
      throw AuthenticationError("Missing signature");
    }

    let valid = false;
    try {
      const key = crypto.createPublicKey({
        key: Buffer.concat([
          ed25519SpkiPrefix,
          Buffer.from(env.DISCORD_PUBLIC_KEY, "hex"),
        ]),
        format: "der",
        type: "spki",
      });
      valid = crypto.verify(
        null,
        Buffer.from(timestamp + rawBody),
        key,
        Buffer.from(signature, "hex")
      );
    } catch {
      valid = false;
    }

    if (!valid) {
      throw AuthenticationError("Invalid signature");
    }
  }

  private async request(
    method: "GET" | "POST" | "PATCH",
    url: string,
    options: {
      body?: object;
      form?: Record<string, string>;
      bearer?: string;
      bot?: string;
      basicAuth?: boolean;
    } = {}
  ): Promise<unknown> {
    const headers: Record<string, string> = {};
    let body: string | undefined;

    if (options.form) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = new URLSearchParams(options.form).toString();
    } else if (options.body) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    if (options.basicAuth) {
      headers.Authorization = `Basic ${Buffer.from(
        `${env.DISCORD_CLIENT_ID}:${env.DISCORD_CLIENT_SECRET}`
      ).toString("base64")}`;
    } else if (options.bearer) {
      headers.Authorization = `Bearer ${options.bearer}`;
    } else if (options.bot) {
      headers.Authorization = `Bot ${options.bot}`;
    }

    const response = await fetch(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
      timeout: 10 * Second.ms,
    });
    if (!response.ok) {
      throw InvalidRequestError(
        `Discord responded with status ${response.status}`
      );
    }

    return response.status === 204 ? undefined : response.json();
  }
}
