import * as React from "react";
import { useTranslation } from "react-i18next";
import { IntegrationService, type IntegrationType } from "@shared/types";
import { ChatUtils } from "@shared/utils/ChatUtils";
import Button from "~/components/Button";
import { generateOAuthStateNonce } from "~/utils/oauth";
import { redirectTo } from "~/utils/urls";
import { DiscordUtils } from "../../shared/DiscordUtils";

interface Props {
  /** The type of integration to create. */
  type: IntegrationType;
  /** The OAuth scopes to request. */
  scopes: string[];
  /** The state to pass through the OAuth flow. */
  state: { teamId: string; collectionId?: string };
  /** An icon shown in the button. */
  icon?: React.ReactNode;
  /** The button label. */
  label?: string;
}

/**
 * A button that starts a Discord install flow.
 */
export function DiscordButton({
  type,
  scopes,
  state: stateData,
  label,
  icon,
}: Props) {
  const { t } = useTranslation();

  const handleClick = () => {
    const nonce = generateOAuthStateNonce(
      ChatUtils.nonceCookie(IntegrationService.Discord)
    );
    const { teamId, ...rest } = stateData;
    const state = ChatUtils.createState(teamId, type, { nonce, ...rest });
    redirectTo(
      DiscordUtils.authUrl(
        state,
        scopes,
        ChatUtils.connectUrl(IntegrationService.Discord)
      )
    );
  };

  return (
    <Button onClick={handleClick} icon={icon} neutral>
      {label || t("Add to Discord")}
    </Button>
  );
}
