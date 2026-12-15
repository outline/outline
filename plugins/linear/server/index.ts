import { IntegrationService } from "@shared/types";
import { Minute } from "@shared/utils/time";
import { Hook, PluginManager } from "@server/utils/PluginManager";
import config from "../plugin.json";
import { LinearUtils } from "../shared/LinearUtils";
import router from "./api/linear";
import env from "./env";
import { Linear } from "./linear";
import LinearProcessor from "./processors/LinearProcessor";
import LinearBacklinksTask from "./tasks/LinearBacklinksTask";
import UploadIntegrationLogoTask from "@server/queues/tasks/UploadIntegrationLogoTask";
import { uninstall } from "./uninstall";

PluginManager.add({
  type: Hook.IntegrationSettings,
  value: { service: IntegrationService.Linear, keys: ["linear"] },
});

const enabled = !!env.LINEAR_CLIENT_ID && !!env.LINEAR_CLIENT_SECRET;

if (enabled) {
  PluginManager.add([
    {
      ...config,
      type: Hook.API,
      value: router,
    },
    {
      type: Hook.Task,
      value: UploadIntegrationLogoTask,
    },
    {
      type: Hook.UnfurlProvider,
      name: "Linear",
      value: { unfurl: Linear.unfurl, cacheExpiry: Minute.seconds },
    },
    {
      type: Hook.MentionProvider,
      value: (url: URL) => LinearUtils.mentionType(url),
    },
    {
      type: Hook.Processor,
      value: LinearProcessor,
    },
    {
      type: Hook.Task,
      value: LinearBacklinksTask,
    },
    {
      type: Hook.Uninstall,
      value: uninstall,
    },
  ]);
}
