import { orderBy } from "es-toolkit/compat";
import { observer } from "mobx-react";
import { GlobeIcon, NewDocumentIcon } from "outline-icons";
import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import { Pagination } from "@shared/constants";
import { FileOperationType } from "@shared/types";
import { cdnPath } from "@shared/utils/urls";
import type FileOperation from "~/models/FileOperation";
import ImportModel from "~/models/Import";
import Badge from "~/components/Badge";
import Heading from "~/components/Heading";
import MarkdownIcon from "~/components/Icons/MarkdownIcon";
import OutlineIcon from "~/components/Icons/OutlineIcon";
import PaginatedList from "~/components/PaginatedList";
import Scene from "~/components/Scene";
import Text from "~/components/Text";
import Tooltip from "~/components/Tooltip";
import env from "~/env";
import useStores from "~/hooks/useStores";
import type { PluginValueMap } from "~/utils/PluginManager";
import { Hook, PluginManager } from "~/utils/PluginManager";
import FileOperationListItem from "./components/FileOperationListItem";
import ImportJSONDialog from "./components/ImportJSONDialog";
import { ImportListItem } from "./components/ImportListItem";
import ImportMarkdownDialog from "./components/ImportMarkdownDialog";
import ImportOKFDialog from "./components/ImportOKFDialog";
import { OptionCard, OptionGrid } from "./components/OptionCard";

interface Config {
  /** The title of the import. */
  title: string;
  /** The auxiliary descriptive text of the import. */
  subtitle: string;
  /** An icon to denote the kind of import. */
  icon: React.ReactElement;
  /** The dialog that starts the import. */
  dialog: React.ReactElement;
}

function useImportsConfig() {
  const { t } = useTranslation();
  const appName = env.APP_NAME;

  return React.useMemo<Config[]>(
    () => [
      {
        title: t("Markdown"),
        subtitle: t(
          "Import a zip file of Markdown documents (exported from version 0.67.0 or earlier)"
        ),
        icon: <MarkdownIcon size={28} />,
        dialog: <ImportMarkdownDialog />,
      },
      {
        title: "OKF",
        subtitle: t(
          "Import a zip file of Markdown documents in the Open Knowledge Format"
        ),
        icon: <GlobeIcon size={28} />,
        dialog: <ImportOKFDialog />,
      },
      {
        title: "JSON",
        subtitle: t(
          "Import a JSON data file exported from another {{ appName }} instance",
          {
            appName,
          }
        ),
        icon: <OutlineIcon size={28} cover />,
        dialog: <ImportJSONDialog />,
      },
    ],
    [t, appName]
  );
}

const PluginImport = observer(function PluginImport({
  value: { useAction, ...rest },
}: {
  value: PluginValueMap[Hook.Imports];
}) {
  const { t } = useTranslation();
  const { onClick, disabledReason } = useAction();

  return (
    <OptionCard
      {...rest}
      onClick={onClick}
      disabled={!!disabledReason}
      actions={
        disabledReason && (
          <Tooltip content={disabledReason}>
            <Badge tabIndex={0}>{t("Disabled")}</Badge>
          </Tooltip>
        )
      }
    />
  );
});

function Import() {
  const { t } = useTranslation();
  const { fileOperations, imports, dialogs } = useStores();
  const configs = useImportsConfig();
  const appName = env.APP_NAME;

  const [, setForceRender] = React.useState(0);
  const offset = React.useMemo(() => ({ imports: 0, fileOperations: 0 }), []);

  const fetchImports = React.useCallback(async () => {
    const [importsArr, fileOpsArr] = await Promise.all([
      imports.fetchPage({
        offset: offset.imports,
        limit: Pagination.defaultLimit,
      }),
      fileOperations.fetchPage({
        type: FileOperationType.Import,
        offset: offset.fileOperations,
        limit: Pagination.defaultLimit,
      }),
    ]);

    const pageImports = orderBy(
      [...importsArr, ...fileOpsArr],
      "createdAt",
      "desc"
    ).slice(0, Pagination.defaultLimit);

    const apiImportsCount = pageImports.filter(
      (item) => item instanceof ImportModel
    ).length;

    offset.imports += apiImportsCount;
    offset.fileOperations += pageImports.length - apiImportsCount;

    // needed to re-render after mobx store and offset is updated
    setForceRender((s) => ++s);

    return pageImports;
  }, [imports, fileOperations, offset]);

  const allImports = orderBy(
    [
      ...imports.orderedData,
      ...fileOperations.filter({ type: FileOperationType.Import }),
    ],
    "createdAt",
    "desc"
  ).slice(0, offset.imports + offset.fileOperations);

  return (
    <Scene title={t("Import")} icon={<NewDocumentIcon />}>
      <Heading>{t("Import")}</Heading>
      <Text as="p" type="secondary">
        <Trans>
          Quickly transfer your existing documents, pages, and files from other
          tools and services into {{ appName }}. You can also drag and drop any
          HTML, Markdown, and text documents directly into Collections in the
          app.
        </Trans>
      </Text>

      <OptionGrid>
        {configs.map(({ dialog, ...config }) => (
          <OptionCard
            key={config.title}
            {...config}
            onClick={() =>
              dialogs.openModal({ title: t("Import data"), content: dialog })
            }
          />
        ))}
        {PluginManager.getHooks(Hook.Imports).map((plugin) => (
          <PluginImport key={plugin.id} value={plugin.value} />
        ))}
        <OptionCard
          title="Confluence"
          subtitle={t("Import pages from a Confluence instance")}
          icon={
            <img src={cdnPath("/images/confluence.png")} alt="" width={28} />
          }
          actions={<Badge>{t("Enterprise")}</Badge>}
          disabled
        />
      </OptionGrid>
      <PaginatedList<ImportModel | FileOperation>
        items={allImports}
        fetch={fetchImports}
        heading={
          <h2>
            <Trans>Recent imports</Trans>
          </h2>
        }
        renderItem={(item) =>
          item instanceof ImportModel ? (
            <ImportListItem key={item.id} importModel={item} />
          ) : (
            <FileOperationListItem key={item.id} fileOperation={item} />
          )
        }
      />
    </Scene>
  );
}

export default observer(Import);
