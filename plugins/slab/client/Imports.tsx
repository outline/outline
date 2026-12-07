import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import useStores from "~/hooks/useStores";
import { ImportSlabDialog } from "./components/ImportSlabDialog";

/**
 * Hook that provides the handler that starts an import from Slab.
 *
 * @returns the click handler for the import option.
 */
export function useSlabImport() {
  const { t } = useTranslation();
  const { dialogs } = useStores();

  const onClick = useCallback(() => {
    dialogs.openModal({
      title: t("Import data"),
      content: <ImportSlabDialog />,
    });
  }, [t, dialogs]);

  return { onClick };
}
