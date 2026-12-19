import { observer } from "mobx-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import Button, { type Props } from "~/components/Button";
import { DropdownMenu } from "~/components/Menu/DropdownMenu";
import { createAction } from "~/actions";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import { useMenuAction } from "~/hooks/useMenuAction";
import { generateOAuthStateNonce } from "~/utils/oauth";
import { redirectTo } from "~/utils/urls";
import { LinearOAuthNonceCookie, LinearUtils } from "../../shared/LinearUtils";

/**
 * A "Connect" button with a menu to connect Linear with read access, or with
 * read and write access.
 */
export const LinearConnectButton = observer(function LinearConnectButton(
  props: Props<"button">
) {
  const { t } = useTranslation();
  const team = useCurrentTeam();

  const actions = useMemo(() => {
    const section = "Linear";
    const connect = (write: boolean) => {
      const nonce = generateOAuthStateNonce(LinearOAuthNonceCookie);
      redirectTo(
        LinearUtils.authUrl({ state: { teamId: team.id, nonce }, write })
      );
    };

    return [
      createAction({
        name: t("Read access"),
        description: t("Show previews of Linear issues and projects."),
        section,
        perform: () => connect(false),
      }),
      createAction({
        name: t("Read and write access"),
        description: t(
          "Also add a backlink to the document on each Linear issue and project that it mentions."
        ),
        section,
        perform: () => connect(true),
      }),
    ];
  }, [t, team.id]);

  const rootAction = useMenuAction(actions);

  return (
    <DropdownMenu action={rootAction} ariaLabel={t("Connect")}>
      <Button neutral disclosure {...props}>
        {t("Connect")}
      </Button>
    </DropdownMenu>
  );
});
