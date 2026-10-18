import { z } from "zod";
import { BaseSchema } from "@server/routes/api/schema";

const BaseIdSchema = z.object({
  /** Proposal Id */
  id: z.uuid(),
});

export const ProposalsListSchema = BaseSchema.extend({
  body: z.object({
    /** Id of the document to list proposals for */
    documentId: z.uuid(),
  }),
});

export type ProposalsListReq = z.infer<typeof ProposalsListSchema>;

export const ProposalsInfoSchema = BaseSchema.extend({
  body: BaseIdSchema,
});

export type ProposalsInfoReq = z.infer<typeof ProposalsInfoSchema>;

export const ProposalsDiffSchema = BaseSchema.extend({
  body: BaseIdSchema,
});

export type ProposalsDiffReq = z.infer<typeof ProposalsDiffSchema>;

export const ProposalsAcceptSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    /** Accept only these patches, defaults to every pending patch */
    patchIds: z.array(z.uuid()).optional(),
  }),
});

export type ProposalsAcceptReq = z.infer<typeof ProposalsAcceptSchema>;

export const ProposalsRejectSchema = BaseSchema.extend({
  body: BaseIdSchema.extend({
    /** Reject only these patches, defaults to every pending patch */
    patchIds: z.array(z.uuid()).optional(),
  }),
});

export type ProposalsRejectReq = z.infer<typeof ProposalsRejectSchema>;
