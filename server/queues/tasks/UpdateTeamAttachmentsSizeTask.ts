import { Attachment, Team } from "@server/models";
import { BaseTask, TaskPriority } from "./base/BaseTask";
import { sequelizeReadOnly } from "@server/storage/database";
import type { Context } from "@server/types";

type Props = {
  /** The teamId to operate on */
  teamId: string;
};

/**
 * A task that updates the team stats.
 */
export default class UpdateTeamAttachmentsSizeTask extends BaseTask<Props> {
  protected jobId({ teamId }: Props) {
    return `update-team-attachments-size:${teamId}`;
  }

  public async perform(ctx: Context, { teamId }: Props) {
    const sizeInBytes = await Attachment.getTotalSizeForTeam(
      sequelizeReadOnly,
      teamId
    );
    if (!sizeInBytes) {
      return;
    }

    await Team.update(
      { approximateTotalAttachmentsSize: sizeInBytes },
      { where: { id: teamId } }
    );
  }

  public get options() {
    return {
      attempts: 1,
      priority: TaskPriority.Background,
    };
  }
}
