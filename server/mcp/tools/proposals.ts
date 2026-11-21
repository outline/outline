import crypto from "crypto";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import AuthenticationHelper from "@shared/helpers/AuthenticationHelper";
import { TextEditMode } from "@shared/types";
import documentProposalCreator from "@server/commands/documentProposalCreator";
import documentProposalRejecter from "@server/commands/documentProposalRejecter";
import { AuthorizationError } from "@server/errors";
import { Document, Proposal } from "@server/models";
import { authorize } from "@server/policies";
import { sequelize } from "@server/storage/database";
import {
  buildAPIContext,
  editFindTextDescription,
  editModeDescription,
  editTextDescription,
  error,
  optionalString,
  success,
  withTracing,
} from "../util";

/**
 * Registers proposal-related MCP tools on the given server, filtered by the
 * OAuth scopes granted to the current token.
 *
 * @param server - the MCP server instance to register tools on.
 * @param scopes - the OAuth scopes granted to the access token.
 */
export function proposalTools(server: McpServer, scopes: string[]) {
  if (AuthenticationHelper.canAccess("proposals.create", scopes)) {
    server.registerTool(
      "propose_document_update",
      {
        title: "Propose document update",
        description:
          'Proposes a text edit to an existing document for a person to review. The edit is not applied until a reviewer accepts it in Outline. Use this tool by default for text edits in interactive sessions, unless the user explicitly asks to edit the document directly. Edits from the same session are grouped into one proposal; pass proposalId to add an edit to a specific proposal. When editing, always prefer editMode "patch" with findText and text, as it preserves the formatting of the rest of the document. Use withdraw_proposal to withdraw a proposal.',
        annotations: {
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
          readOnlyHint: false,
        },
        inputSchema: z.object({
          id: z
            .string()
            .describe("The unique identifier of the document to edit."),
          text: z.string().describe(editTextDescription),
          editMode: z
            .enum(TextEditMode)
            .optional()
            .describe(editModeDescription),
          findText: optionalString().describe(editFindTextDescription),
          title: optionalString().describe(
            "A short label for the proposal, shown to the reviewer. Required when the edit creates a new proposal. This does not change the document title."
          ),
          rationale: optionalString().describe(
            "An optional explanation of why the change is proposed, shown to the reviewer."
          ),
          proposalId: optionalString().describe(
            "The ID of an existing proposal to add this edit to. When omitted, edits from the same session are grouped into one proposal, created on first use."
          ),
          sessionId: optionalString().describe(
            "An identifier for the current run, used to group edits into one proposal. Defaults to a value derived from the access token."
          ),
        }),
      },
      withTracing("propose_document_update", async (input, context) => {
        try {
          const ctx = buildAPIContext(context);
          const { user } = ctx.state.auth;

          const document = await Document.findByPk(input.id, {
            userId: user.id,
            includeState: true,
            rejectOnEmpty: true,
          });
          authorize(user, "createProposal", document);

          const sessionId =
            input.sessionId ??
            crypto
              .createHash("sha256")
              .update(ctx.state.auth.token)
              .digest("hex")
              .slice(0, 32);

          const { proposal, patch } = await sequelize.transaction(
            async (transaction) => {
              ctx.state.transaction = transaction;
              ctx.context.transaction = transaction;

              return documentProposalCreator(ctx, {
                document,
                proposalId: input.proposalId,
                sessionId,
                title: input.title,
                rationale: input.rationale,
                text: input.text,
                editMode: input.editMode,
                findText: input.findText,
              });
            }
          );

          return success({
            success: true,
            proposalId: proposal.id,
            proposalTitle: proposal.title,
            patchId: patch.id,
            sequence: patch.sequence,
            status: patch.status,
          });
        } catch (err) {
          return error(err);
        }
      })
    );
  }

  if (AuthenticationHelper.canAccess("proposals.reject", scopes)) {
    server.registerTool(
      "withdraw_proposal",
      {
        title: "Withdraw proposal",
        description:
          "Withdraws pending edits from a proposal that you created with propose_document_update. Withdrawn edits are never applied to the document. Pending edits that depend on a withdrawn edit can no longer apply and are marked stale. The proposal is removed once none of its edits are pending.",
        annotations: {
          destructiveHint: true,
          idempotentHint: false,
          openWorldHint: false,
          readOnlyHint: false,
        },
        inputSchema: z.object({
          id: z
            .string()
            .describe("The unique identifier of the proposal to withdraw."),
          patchIds: z
            .array(z.uuid())
            .optional()
            .describe(
              "Withdraw only these patches. Defaults to every pending patch in the proposal."
            ),
        }),
      },
      withTracing("withdraw_proposal", async ({ id, patchIds }, context) => {
        try {
          const ctx = buildAPIContext(context);
          const { user } = ctx.state.auth;

          const resolved = await sequelize.transaction(async (transaction) => {
            ctx.state.transaction = transaction;
            ctx.context.transaction = transaction;

            const proposal = await Proposal.findByPk(id, {
              transaction,
              rejectOnEmpty: true,
            });

            // The policy also allows admins, but this tool is for authors only.
            if (proposal.authorId !== user.id) {
              throw AuthorizationError(
                "Only the author of a proposal can withdraw it"
              );
            }
            authorize(user, "withdraw", proposal);

            return documentProposalRejecter(ctx, { proposal, patchIds });
          });

          return success({
            success: true,
            proposalId: id,
            patches: resolved.map((patch) => ({
              id: patch.id,
              sequence: patch.sequence,
              status: patch.status,
            })),
          });
        } catch (err) {
          return error(err);
        }
      })
    );
  }
}
