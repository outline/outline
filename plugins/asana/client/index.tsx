import type { IntegrationSettings, IntegrationType } from "@shared/types";
import { IntegrationService } from "@shared/types";
import { createLazyComponent } from "~/components/LazyLoad";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import { AsanaUtils } from "../shared/AsanaUtils";
import Icon from "./Icon";

PluginManager.add([
  {
    ...config,
    type: Hook.Settings,
    value: {
      group: "Integrations",
      icon: Icon,
      description:
        "Connect your Asana account to Outline to enable rich, real-time task and project previews inside documents.",
      component: createLazyComponent(() => import("./Settings")),
    },
  },
  {
    ...config,
    type: Hook.MentionProvider,
    value: {
      service: IntegrationService.Asana,
      isMentionable: (url, integration) => {
        const settings =
          integration.settings as IntegrationSettings<IntegrationType.Embed>;
        const resource = AsanaUtils.parseUrl(url);
        if (!resource) {
          return false;
        }

        // Older URLs do not include the workspace, so any connection may match.
        return (
          !resource.workspaceId ||
          !!settings.asana?.workspaces.some(
            (workspace) => workspace.id === resource.workspaceId
          )
        );
      },
      mentionType: (url) => AsanaUtils.mentionType(url),
    },
  },
]);
