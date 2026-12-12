import { NotFoundError, PaymentRequiredError } from "@server/errors";
import type { Context } from "@server/types";
import { Document } from "@server/models";
import { authorize } from "@server/policies";

interface Props {
  id: string;
  ctx: Context;
  includeState?: boolean;
}

/**
 * Loads a document and checks access to its current or deleted version.
 *
 * @param props the authenticated context, document identifier, and state option.
 * @returns the document the actor can read or restore.
 * @throws if the document is missing, inaccessible, or part of a trial import.
 */
export default async function loadDocument({
  id,
  ctx,
  includeState,
}: Props): Promise<Document> {
  const { user } = ctx.auth;
  const document = await Document.findByPkWithCtx(ctx, id, {
    paranoid: false,
    includeState,
  });

  if (!document) {
    throw NotFoundError();
  }

  authorize(user, document.deletedAt ? "restore" : "read", document);

  if (document.isTrialImport) {
    throw PaymentRequiredError();
  }

  return document;
}
