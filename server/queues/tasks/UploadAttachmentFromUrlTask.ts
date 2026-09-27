import { errToString } from "@shared/utils/error";
import { Attachment } from "@server/models";
import { runInTransaction } from "@server/storage/database";
import FileStorage from "@server/storage/files";
import type { Context } from "@server/types";
import { BaseTask, TaskPriority } from "./base/BaseTask";

type Props = {
  /** The ID of the attachment */
  attachmentId: string;
  /** The remote URL to upload */
  url: string;
};

/**
 * A task that uploads the provided url to a known attachment.
 */
export default class UploadAttachmentFromUrlTask extends BaseTask<Props> {
  public async perform(ctx: Context, props: Props) {
    const attachment = await Attachment.findByPk(props.attachmentId, {
      rejectOnEmpty: true,
    });

    try {
      const res = await FileStorage.storeFromUrl(
        props.url,
        attachment.key,
        attachment.acl
      );

      if (!res?.url) {
        return { error: "Failed to upload file from URL" };
      }

      await runInTransaction(ctx, (ctx) =>
        attachment.updateWithCtx(ctx, {
          url: res.url,
          size: res.contentLength,
          contentType: res.contentType,
        })
      );
    } catch (err) {
      return { error: errToString(err) };
    }

    return {};
  }

  public get options() {
    return {
      attempts: 3,
      priority: TaskPriority.Normal,
    };
  }
}
