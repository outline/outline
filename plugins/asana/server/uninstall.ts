import { toError } from "@shared/utils/error";
import type { IntegrationType } from "@shared/types";
import { IntegrationService } from "@shared/types";
import Logger from "@server/logging/Logger";
import type { Integration } from "@server/models";
import { Asana } from "./asana";

export async function uninstall(
  integration: Integration<IntegrationType.Embed>
) {
  if (integration.service !== IntegrationService.Asana) {
    return;
  }

  const authentication = await integration.$get("authentication");

  if (!authentication) {
    return;
  }

  try {
    await Asana.revokeAccess(authentication.refreshToken);
  } catch (err) {
    // suppress error since this is a best-effort operation.
    Logger.error("Failed to revoke Asana refresh token", toError(err));
  }
}
