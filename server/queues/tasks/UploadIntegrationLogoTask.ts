import { cloneDeep, set } from "es-toolkit/compat";
import { AttachmentPreset } from "@shared/types";
import attachmentCreator from "@server/commands/attachmentCreator";
import type { SerializedContext } from "@server/context";
import { createContext } from "@server/context";
import { Integration, User } from "@server/models";
import { BaseTask, TaskPriority } from "@server/queues/tasks/base/BaseTask";
import type { Context } from "@server/types";

type Props = {
  /** The integrationId to operate on */
  integrationId: string;
  /** The original logoUrl from third-party service */
  logoUrl: string;
  /** The path in the integration settings to store the uploaded url at, missing on older jobs */
  settingsPath?: string[];
};

/**
 * A task that uploads the provided logoUrl to storage and updates the
 * associated integration record with the new url.
 */
export default class UploadIntegrationLogoTask extends BaseTask<Props> {
  public async perform(ctx: Context, props: Props) {
    const { settingsPath } = props;
    if (!settingsPath) {
      return;
    }

    const integration = await Integration.scope("withAuthentication").findByPk(
      props.integrationId
    );
    if (!integration) {
      return;
    }

    const attachment = await attachmentCreator({
      name: "logo",
      url: props.logoUrl,
      user: ctx.auth.user,
      preset: AttachmentPreset.Avatar,
      ctx,
      fetchOptions: {
        headers: {
          Authorization: `Bearer ${integration.authentication.token}`,
        },
      },
    });

    if (!attachment) {
      return;
    }

    integration.settings = set(
      cloneDeep(integration.settings ?? {}),
      settingsPath,
      attachment.url
    );
    integration.changed("settings", true);
    await integration.save();
  }

  public get options() {
    return {
      attempts: 3,
      priority: TaskPriority.Normal,
    };
  }

  protected async createContext(context: SerializedContext, props: Props) {
    const integration = await Integration.findByPk(props.integrationId);
    const user = integration
      ? await User.findByPk(integration.userId, { rejectOnEmpty: true })
      : undefined;
    return createContext({
      user: user ?? undefined,
      authType: context.authType,
      ip: context.ip,
    });
  }
}
