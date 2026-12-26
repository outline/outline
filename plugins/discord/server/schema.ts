import { z } from "zod";

/** The interaction types that Outline handles. */
export enum InteractionType {
  Ping = 1,
  ApplicationCommand = 2,
  MessageComponent = 3,
}

const DiscordUserSchema = z.object({ id: z.string() });

/** An interaction received at the interactions endpoint. */
export const InteractionSchema = z.object({
  body: z.object({
    type: z.number(),
    application_id: z.string(),
    token: z.string(),
    guild_id: z.string().optional(),
    member: z.object({ user: DiscordUserSchema }).optional(),
    user: DiscordUserSchema.optional(),
    data: z
      .object({
        name: z.string().optional(),
        options: z
          .array(
            z.object({
              name: z.string(),
              value: z.unknown().optional(),
            })
          )
          .optional(),
        custom_id: z.string().optional(),
        values: z.array(z.string()).optional(),
      })
      .optional(),
  }),
});

/** The response of the OAuth token endpoint. */
export const OAuthTokenSchema = z.object({
  access_token: z.string(),
  scope: z.string(),
  guild: z.object({ id: z.string() }).optional(),
  webhook: z
    .object({
      url: z.string(),
      channel_id: z.string(),
      guild_id: z.string().optional(),
    })
    .optional(),
});

/** The response of the client credentials grant. */
export const ClientCredentialsSchema = z.object({
  access_token: z.string(),
});

/** The current user of an access token. */
export const CurrentUserSchema = DiscordUserSchema;

/** A channel. */
export const ChannelSchema = z.object({
  id: z.string(),
  name: z.string().nullish(),
});
