import React from "react";
import { useTranslation } from "react-i18next";
import { useHistory } from "react-router-dom";
import { toast } from "sonner";
import env from "@shared/env";
import { IntegrationService } from "@shared/types";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import useQuery from "~/hooks/useQuery";
import useStores from "~/hooks/useStores";
import { generateOAuthStateNonce } from "~/utils/oauth";
import { redirectTo } from "~/utils/urls";
import { NotionOAuthNonceCookie, NotionUtils } from "../shared/NotionUtils";
import { ImportDialog } from "./components/ImportDialog";

/**
 * Hook that provides the handler that starts an import from Notion, and opens
 * the import dialog on return from the OAuth flow.
 *
 * @returns the click handler for the import option, and the reason it is unavailable, if any.
 */
export function useNotionImport() {
  const { t } = useTranslation();
  const { dialogs } = useStores();
  const team = useCurrentTeam();
  const history = useHistory();
  const queryParams = useQuery();

  const appName = env.APP_NAME;

  const service = queryParams.get("service");
  const oauthSuccess = queryParams.get("success") === "";
  const oauthError = queryParams.get("error");
  const integrationId = queryParams.get("integrationId");

  const clearQueryParams = React.useCallback(() => {
    history.replace({
      pathname: history.location.pathname,
      search: "",
    });
  }, [history]);

  const handleSubmit = React.useCallback(() => {
    dialogs.closeAllModals();
    clearQueryParams();
  }, [dialogs, clearQueryParams]);

  React.useEffect(() => {
    if (
      integrationId &&
      oauthSuccess &&
      service === IntegrationService.Notion
    ) {
      dialogs.openModal({
        title: t("Import data"),
        content: (
          <ImportDialog integrationId={integrationId} onSubmit={handleSubmit} />
        ),
        onClose: clearQueryParams,
      });
    }
  }, [
    t,
    dialogs,
    oauthSuccess,
    service,
    clearQueryParams,
    handleSubmit,
    integrationId,
  ]);

  React.useEffect(() => {
    if (!oauthError) {
      return;
    }

    if (oauthError === "access_denied") {
      toast.error(
        t(
          "Whoops, you need to accept the permissions in Notion to connect {{ appName }} to your workspace. Try again?",
          {
            appName,
          }
        )
      );
    } else {
      toast.error(
        t(
          "Something went wrong while authenticating your request. Please try logging in again."
        )
      );
    }
  }, [t, appName, oauthError]);

  const handleConnect = React.useCallback(() => {
    const nonce = generateOAuthStateNonce(NotionOAuthNonceCookie);
    redirectTo(NotionUtils.authUrl({ state: { teamId: team.id, nonce } }));
  }, [team.id]);

  return {
    onClick: handleConnect,
    disabledReason: env.NOTION_CLIENT_ID
      ? undefined
      : t(
          "The Notion integration is currently disabled. Please set the associated environment variables and restart the server to enable the integration."
        ),
  };
}
