import { isEmpty } from "es-toolkit/compat";
import { z } from "zod";
import { SubscriptionType } from "@shared/types";
import { ValidateDocumentId } from "@server/validation";
import { BaseSchema } from "../schema";

const SubscriptionBody = z
  .object({
    event: z.literal(SubscriptionType.Document),
    collectionId: z.uuid().optional(),
    documentId: z
      .string()
      .refine(ValidateDocumentId.isValid, {
        message: ValidateDocumentId.message,
      })
      .optional(),
  })
  .refine((obj) => !(isEmpty(obj.collectionId) && isEmpty(obj.documentId)), {
    error: "one of collectionId or documentId is required",
  })
  .refine((obj) => !(!isEmpty(obj.collectionId) && !isEmpty(obj.documentId)), {
    error: "only one of collectionId or documentId may be provided",
  });

export const SubscriptionsListSchema = BaseSchema.extend({
  body: SubscriptionBody,
});

export type SubscriptionsListReq = z.infer<typeof SubscriptionsListSchema>;

export const SubscriptionsInfoSchema = BaseSchema.extend({
  body: SubscriptionBody,
});

export type SubscriptionsInfoReq = z.infer<typeof SubscriptionsInfoSchema>;

export const SubscriptionsCreateSchema = BaseSchema.extend({
  body: SubscriptionBody,
});

export type SubscriptionsCreateReq = z.infer<typeof SubscriptionsCreateSchema>;

export const SubscriptionsDeleteSchema = BaseSchema.extend({
  body: z.object({
    id: z.uuid(),
  }),
});

export type SubscriptionsDeleteReq = z.infer<typeof SubscriptionsDeleteSchema>;

export const SubscriptionsDeleteTokenSchema = BaseSchema.extend({
  query: z
    .object({
      follow: z.string().prefault(""),
      userId: z.uuid(),
      documentId: z.uuid().optional(),
      collectionId: z.uuid().optional(),
      token: z.string(),
    })
    .refine((obj) => !!obj.documentId !== !!obj.collectionId, {
      error: "exactly one of collectionId or documentId is required",
    }),
});

export type SubscriptionsDeleteTokenReq = z.infer<
  typeof SubscriptionsDeleteTokenSchema
>;
