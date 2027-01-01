import { createLazyComponent } from "~/components/LazyLoad";
import env from "~/env";
import { Hook, PluginManager } from "~/utils/PluginManager";
import config from "../plugin.json";
import Icon from "./Icon";

PluginManager.add([
  {
    ...config,
    type: Hook.Settings,
    value: {
      group: "Integrations",
      icon: Icon,
      description:
        "Search your knowledge base directly in Discord with the /outline command, and get notifications on new or updated docs.",
      component: createLazyComponent(() => import("./Settings")),
      enabled: () => !!env.DISCORD_PUBLIC_KEY,
    },
  },
  {
    ...config,
    type: Hook.Icon,
    value: Icon,
  },
]);
