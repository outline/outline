import { observer } from "mobx-react";
import { DownloadIcon } from "outline-icons";
import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import type FileOperation from "~/models/FileOperation";
import Heading from "~/components/Heading";
import PaginatedList from "~/components/PaginatedList";
import Scene from "~/components/Scene";
import Text from "~/components/Text";
import useCurrentUser from "~/hooks/useCurrentUser";
import useStores from "~/hooks/useStores";
import { ExportDialog, exportFormats } from "~/components/Export/ExportDialog";
import FileOperationListItem from "./components/FileOperationListItem";
import { OptionCard, OptionGrid } from "./components/OptionCard";

function Export() {
  const { t } = useTranslation();
  const user = useCurrentUser();
  const { fileOperations, dialogs } = useStores();

  const handleExport = React.useCallback(
    (format: (typeof exportFormats)[number]) => {
      dialogs.openModal({
        title: t("Export as {{ format }}", { format: format.title }),
        content: (
          <ExportDialog
            format={format.value}
            onSubmit={dialogs.closeAllModals}
          />
        ),
      });
    },
    [dialogs, t]
  );

  return (
    <Scene title={t("Export")} icon={<DownloadIcon />}>
      <Heading>{t("Export")}</Heading>
      <Text as="p" type="secondary">
        <Trans
          defaults="A full export might take some time. Consider exporting a single document or collection. You may leave this page once the export has started – if you have notifications enabled, we will email a link to <em>{{ userEmail }}</em> when it’s complete."
          values={{
            userEmail: user.email,
          }}
          components={{
            em: <strong />,
          }}
        />
      </Text>
      <OptionGrid>
        {exportFormats.map((format) => (
          <OptionCard
            key={format.value}
            title={format.title}
            subtitle={format.extension}
            icon={format.icon}
            onClick={() => handleExport(format)}
          />
        ))}
      </OptionGrid>
      <PaginatedList<FileOperation>
        items={fileOperations.exports}
        fetch={fileOperations.fetchPage}
        options={{
          type: "export",
        }}
        heading={
          <h2>
            <Trans>Recent exports</Trans>
          </h2>
        }
        renderItem={(item) => (
          <FileOperationListItem key={item.id} fileOperation={item} />
        )}
      />
    </Scene>
  );
}

export default observer(Export);
