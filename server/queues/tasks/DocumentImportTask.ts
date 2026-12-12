import { errToString } from "@shared/utils/error";
import type { SourceMetadata } from "@shared/types";
import documentCreator from "@server/commands/documentCreator";
import documentImporter from "@server/commands/documentImporter";
import { InvalidRequestError } from "@server/errors";
import type { SerializedContext } from "@server/context";
import { createContext } from "@server/context";
import { Document, User } from "@server/models";
import FileStorage from "@server/storage/files";
import type { Context } from "@server/types";
import { runInTransaction } from "@server/storage/database";
import { BaseTask, TaskPriority } from "./base/BaseTask";

type Props = {
  /** The content to import, for callers that hold it in memory. */
  content?: string;
  /** The file storage key the content is staged under, removed once imported. */
  key?: string;
  /** Name and mime type of the content, recorded on the created document. */
  sourceMetadata: Pick<Required<SourceMetadata>, "fileName" | "mimeType">;
  /** Attributes for the created document, taking precedence over those derived from the content. */
  attributes?: {
    title?: string;
    icon?: string;
    color?: string;
    fullWidth?: boolean;
    ownerIds?: string[];
  };
  publish?: boolean;
  collectionId?: string | null;
  parentDocumentId?: string | null;
};

export type DocumentImportTaskResponse =
  | {
      documentId: string;
    }
  | {
      error: string;
    };

export default class DocumentImportTask extends BaseTask<Props> {
  /**
   * Imports a document on a worker, keeping conversion off the process that
   * received the request, and blocks until the worker has finished.
   *
   * @param ctx the API context of the importing user.
   * @param props the content to import and attributes for the created document.
   * @returns the created document.
   * @throws InvalidRequestError if the content could not be converted.
   */
  public static async scheduleAndWait(
    ctx: Context,
    props: Props
  ): Promise<Document> {
    const job = await new DocumentImportTask().schedule(ctx, props);
    const response: DocumentImportTaskResponse = await job.finished();

    if ("error" in response) {
      throw InvalidRequestError(response.error);
    }

    return Document.findByPk(response.documentId, {
      userId: ctx.auth.user.id,
      rejectOnEmpty: true,
    });
  }

  public async perform(
    ctx: Context,
    {
      key,
      content,
      sourceMetadata,
      attributes,
      publish,
      collectionId,
      parentDocumentId,
    }: Props
  ): Promise<DocumentImportTaskResponse> {
    try {
      let body: Buffer | string;
      if (key) {
        body = await FileStorage.getFileBuffer(key);
      } else if (content !== undefined) {
        // Empty content is valid and imports an empty document, so only a
        // missing one is rejected.
        body = content;
      } else {
        throw InvalidRequestError("one of key or content is required");
      }

      // Run document conversion and image downloading outside a transaction
      const { text, state, title, icon } = await documentImporter({
        user: ctx.auth.user,
        fileName: sourceMetadata.fileName,
        mimeType: sourceMetadata.mimeType,
        content: body,
        ctx,
      });

      const document = await runInTransaction(ctx, (ctx) =>
        documentCreator(ctx, {
          sourceMetadata,
          title: attributes?.title ?? title,
          icon: attributes?.icon ?? icon,
          color: attributes?.color,
          fullWidth: attributes?.fullWidth,
          ownerIds: attributes?.ownerIds,
          text,
          state,
          publish,
          collectionId,
          parentDocumentId,
        })
      );
      return { documentId: document.id };
    } catch (err) {
      return { error: errToString(err) };
    } finally {
      if (key) {
        await FileStorage.deleteFile(key);
      }
    }
  }

  public get options() {
    return {
      attempts: 1,
      priority: TaskPriority.Normal,
    };
  }

  protected async createContext(context: SerializedContext, props: Props) {
    // Jobs queued before tasks carried a context store the actor in props.
    const actorId =
      context.actorId ??
      ("userId" in props && typeof props.userId === "string"
        ? props.userId
        : undefined);
    if (!actorId) {
      return super.createContext(context, props);
    }

    // documentCreator authorizes against the actor's team.
    const user = await User.scope("withTeam").findByPk(actorId, {
      rejectOnEmpty: true,
    });
    return createContext({ user, authType: context.authType, ip: context.ip });
  }
}
