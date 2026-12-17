import { IntegrationService } from "@shared/types";
import { BaseTask } from "@server/queues/tasks/base/BaseTask";
import { Hook, PluginManager } from "@server/utils/PluginManager";
import type { Context } from "@server/types";

type Props = {
  headers: Record<string, unknown>;
  payload: Record<string, unknown>;
  teamId: string | null;
};

export default class GitLabWebhookTask extends BaseTask<Props> {
  public async perform(
    ctx: Context,
    { headers, payload, teamId }: Props
  ): Promise<void> {
    const plugins = PluginManager.getHooks(Hook.IssueProvider);
    const plugin = plugins.find(
      (p) => p.value.service === IntegrationService.GitLab
    );

    if (!plugin) {
      return;
    }

    await plugin.value.handleWebhook({
      headers,
      payload,
      teamId,
    });
  }
}
