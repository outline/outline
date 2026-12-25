import z from "zod";
import { OAuthClientValidation } from "@shared/validations";
import { OAuthHelper } from "@server/utils/oauth/OAuthHelper";
import { BaseSchema } from "../api/schema";

/** The resources chosen on the consent screen, sent as JSON in a form field. */
export const ResourceAccessSchema = z
  .object({
    collectionIds: z
      .array(z.uuid())
      .max(OAuthClientValidation.maxGrantedResources),
    documentIds: z
      .array(z.uuid())
      .max(OAuthClientValidation.maxGrantedResources),
  })
  .strict()
  .refine((value) => value.collectionIds.length + value.documentIds.length > 0);

export const TokenSchema = BaseSchema.extend({
  body: z.object({
    grant_type: z.string(),
    code: z.string().optional(),
    redirect_uri: z.string().optional(),
    client_id: z.string().optional(),
    client_secret: z.string().optional(),
    refresh_token: z.string().optional(),
    scope: z.string().optional(),
  }),
});

export type TokenReq = z.infer<typeof TokenSchema>;

export const TokenRevokeSchema = BaseSchema.extend({
  body: z.object({
    token: z.string(),
    token_type_hint: z.string().optional(),
  }),
});

export type TokenRevokeReq = z.infer<typeof TokenRevokeSchema>;

// The URIs themselves are validated by the handler, so that it can respond with
// the invalid_redirect_uri error code. The received count is included in the
// message so that clients registering an oversized list, and our own logs, show
// how far over the limit they are.
const redirectUris = z
  .array(z.string().max(OAuthClientValidation.maxRedirectUriLength))
  .min(1)
  .max(OAuthClientValidation.maxRedirectUris, {
    error: (issue) =>
      `expected array to have <=${OAuthClientValidation.maxRedirectUris} items, received ${
        Array.isArray(issue.input) ? issue.input.length : "unknown"
      }`,
  });

export const RegisterSchema = BaseSchema.extend({
  body: z.object({
    // RFC 7591 §2 marks every metadata field as OPTIONAL; some MCP clients
    // omit `client_name` on dynamic registration and currently get rejected.
    // A default is filled in by the handler when the field is absent.
    client_name: z
      .string()
      .min(1)
      .max(OAuthClientValidation.maxNameLength)
      .optional(),
    redirect_uris: redirectUris,
    grant_types: z
      .array(z.enum(OAuthHelper.grantTypes))
      .default(["authorization_code"]),
    response_types: z
      .array(z.enum(OAuthHelper.responseTypes))
      .default([...OAuthHelper.responseTypes]),
    token_endpoint_auth_method: z
      .enum(OAuthHelper.tokenEndpointAuthMethods)
      .default("none"),
    scope: z.string().optional(),
    client_uri: z
      .string()
      .url()
      .max(OAuthClientValidation.maxDeveloperUrlLength)
      .optional(),
    logo_uri: z
      .string()
      .url()
      .max(OAuthClientValidation.maxAvatarUrlLength)
      .optional(),
    contacts: z.array(z.string().email()).optional(),
  }),
});

export type RegisterReq = z.infer<typeof RegisterSchema>;

export const RegisterUpdateSchema = BaseSchema.extend({
  body: z.object({
    client_name: z.string().min(1).max(OAuthClientValidation.maxNameLength),
    redirect_uris: redirectUris,
    client_uri: z
      .string()
      .url()
      .max(OAuthClientValidation.maxDeveloperUrlLength)
      .optional(),
    logo_uri: z
      .string()
      .url()
      .max(OAuthClientValidation.maxAvatarUrlLength)
      .optional(),
  }),
});

export type RegisterUpdateReq = z.infer<typeof RegisterUpdateSchema>;
