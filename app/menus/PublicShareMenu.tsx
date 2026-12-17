import { observer } from "mobx-react";
import { useTranslation } from "react-i18next";
import { DropdownMenu } from "~/components/Menu/DropdownMenu";
import { OverflowMenuButton } from "~/components/Menu/OverflowMenuButton";
import { presentDocument } from "~/actions/definitions/documents";
import { toggleTheme } from "~/actions/definitions/settings";
import { useMenuAction } from "~/hooks/useMenuAction";

const actions = [presentDocument, toggleTheme];

/**
 * Overflow menu shown in the header of publicly shared pages.
 */
export const PublicShareMenu = observer(function PublicShareMenu() {
  const { t } = useTranslation();
  const rootAction = useMenuAction(actions);

  return (
    <DropdownMenu action={rootAction} align="end" ariaLabel={t("Options")}>
      <OverflowMenuButton neutral />
    </DropdownMenu>
  );
});
