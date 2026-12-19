import {
  type AccessGuardContext,
  Hook,
  PluginManager,
} from "@server/utils/PluginManager";

/**
 * Runs every registered access guard in priority order.
 *
 * @param context the access being checked.
 * @throws AccessRestrictedError if a guard denies access.
 */
export async function assertAccessAllowed(context: AccessGuardContext) {
  for (const hook of PluginManager.getHooks(Hook.AccessGuard)) {
    await hook.value(context);
  }
}
