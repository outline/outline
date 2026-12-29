import { IntegrationService } from "@shared/types";
import { Minute } from "@shared/utils/time";
import { Hook, PluginManager } from "@server/utils/PluginManager";
import config from "../plugin.json";
import { AsanaUtils } from "../shared/AsanaUtils";
import router from "./api/asana";
import env from "./env";
import { Asana } from "./asana";
import { uninstall } from "./uninstall";

PluginManager.add({
  type: Hook.IntegrationSettings,
  value: { service: IntegrationService.Asana, keys: ["asana"] },
});

const enabled = !!env.ASANA_CLIENT_ID && !!env.ASANA_CLIENT_SECRET;

if (enabled) {
  PluginManager.add([
    {
      ...config,
      type: Hook.API,
      value: router,
    },
    {
      type: Hook.UnfurlProvider,
      name: "Asana",
      value: { unfurl: Asana.unfurl, cacheExpiry: Minute.seconds },
    },
    {
      type: Hook.MentionProvider,
      value: (url: URL) => AsanaUtils.mentionType(url),
    },
    {
      type: Hook.Uninstall,
      value: uninstall,
    },
  ]);
}
