import { z } from "zod";
import { BaseSchema } from "@server/routes/api/schema";

export const OAuthAuthenticationsListSchema = BaseSchema.extend({
  body: z.object({}),
});

export type OAuthAuthenticationsListReq = z.infer<
  typeof OAuthAuthenticationsListSchema
>;

export const OAuthAuthenticationsDeleteSchema = BaseSchema.extend({
  body: z.object({
    oauthClientId: z.string().uuid(),
    scope: z.array(z.string()).optional(),

    /** Only delete authentications limited to these resources, null for full access. */
    resourceAccess: z
      .object({
        collectionIds: z.array(z.uuid()),
        documentIds: z.array(z.uuid()),
      })
      .nullable()
      .optional(),
  }),
});

export type OAuthAuthenticationsDeleteReq = z.infer<
  typeof OAuthAuthenticationsDeleteSchema
>;
