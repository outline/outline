import { AttachmentPreset } from "@shared/types";
import attachmentCreator from "@server/commands/attachmentCreator";
import type { SerializedContext } from "@server/context";
import { createContext } from "@server/context";
import { Team, User } from "@server/models";
import type { Context } from "@server/types";
import { BaseTask, TaskPriority } from "./base/BaseTask";

type Props = {
  /** The teamId to operate on */
  teamId: string;
  /** The original avatarUrl from the SSO provider */
  avatarUrl: string;
};

/**
 * A task that uploads the provided avatarUrl to S3 storage and updates the
 * team's record with the new url.
 */
export default class UploadTeamAvatarTask extends BaseTask<Props> {
  public async perform(ctx: Context, props: Props) {
    const team = await Team.findByPk(props.teamId, {
      rejectOnEmpty: true,
    });

    const attachment = await attachmentCreator({
      name: "avatar",
      url: props.avatarUrl,
      user: ctx.auth.user,
      preset: AttachmentPreset.Avatar,
      ctx,
    });

    if (attachment) {
      await team.update({ avatarUrl: attachment.redirectUrl });
    }
  }

  public get options() {
    return {
      attempts: 3,
      priority: TaskPriority.Normal,
    };
  }

  protected async createContext(context: SerializedContext, props: Props) {
    // A team is created before its first user, so the event carries no actor.
    const user = await User.findOne({
      where: { teamId: props.teamId },
      rejectOnEmpty: true,
    });
    return createContext({ user, authType: context.authType, ip: context.ip });
  }
}
