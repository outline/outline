import { createLazyComponent } from "~/components/LazyLoad";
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
        "Connect your Granola account to publish meeting notes as documents automatically.",
      component: createLazyComponent(() => import("./Settings")),
      enabled: (_team, user) => !user.isGuest && !user.isViewer,
    },
  },
]);
