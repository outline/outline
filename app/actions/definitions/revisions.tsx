import copy from "copy-to-clipboard";
import {
  LinkIcon,
  RestoreIcon,
  TrashIcon,
  DownloadIcon,
  ExportIcon,
  PrintIcon,
} from "outline-icons";
import { matchPath } from "react-router-dom";
import { toast } from "sonner";
import { ExportContentType } from "@shared/types";
import { RevisionHelper } from "@shared/utils/RevisionHelper";
import Revision from "~/models/Revision";
import stores from "~/stores";
import type { ActionContext } from "~/types";
import {
  ActionSeparator,
  createAction,
  createActionWithChildren,
  createInternalLinkAction,
} from "~/actions";
import { RevisionSection } from "~/actions/sections";
import env from "~/env";
import history from "~/utils/history";
import {
  documentHistoryPath,
  matchDocumentHistory,
  urlify,
} from "~/utils/routeHelpers";

/**
 * The id of the revision that can be restored, there is none for the current
 * version of the document.
 */
function getRestorableRevisionId({ location, getActiveModel }: ActionContext) {
  const match = matchPath<{ revisionId: string }>(location.pathname, {
    path: matchDocumentHistory,
  });
  const id = getActiveModel(Revision)?.id ?? match?.params.revisionId;
  return id?.startsWith("latest") ? undefined : id;
}

/**
 * Whether the given revision is the one currently displayed, as opposed to
 * merely the one a menu was opened from.
 */
function isViewingRevision(
  { location, activeDocumentId }: ActionContext,
  revisionId: string
) {
  const match = matchPath<{ revisionId: string }>(location.pathname, {
    path: matchDocumentHistory,
  });
  const viewing = match?.params.revisionId;

  if (!viewing) {
    return false;
  }

  // The most recent revision is addressed by a placeholder in the url.
  return viewing === "latest"
    ? !!activeDocumentId &&
        RevisionHelper.latestId(activeDocumentId) === revisionId
    : viewing === revisionId;
}

export const restoreRevision = createInternalLinkAction({
  name: ({ t }) => t("Restore"),
  analyticsName: "Restore revision",
  icon: <RestoreIcon />,
  section: RevisionSection,
  visible: (context) =>
    !!context.activeDocumentId &&
    stores.policies.abilities(context.activeDocumentId).update &&
    !!getRestorableRevisionId(context),
  to: (context) => {
    const revisionId = getRestorableRevisionId(context);
    const document = context.activeDocumentId
      ? stores.documents.get(context.activeDocumentId)
      : undefined;

    if (!document || !revisionId) {
      return context.location;
    }

    return {
      pathname: document.path,
      // The page load identifies the request, so that it is not valid after a reload.
      state: { restore: performance.timeOrigin, revisionId },
    };
  },
});

export const deleteRevision = createAction({
  name: ({ t }) => t("Delete"),
  analyticsName: "Delete revision",
  icon: <TrashIcon />,
  section: RevisionSection,
  dangerous: true,
  visible: ({ activeDocumentId }) =>
    !!activeDocumentId && stores.policies.abilities(activeDocumentId).update,
  perform: async ({ t, event, location, activeDocumentId, sidebarContext }) => {
    event?.preventDefault();
    if (!activeDocumentId) {
      return;
    }

    const document = stores.documents.get(activeDocumentId);
    if (!document) {
      return;
    }

    const match = matchPath<{ revisionId: string }>(location.pathname, {
      path: matchDocumentHistory,
    });
    const revisionId = match?.params.revisionId;
    if (revisionId) {
      const revision = stores.revisions.get(revisionId);
      await revision?.delete();
      toast.success(t("This version of the document was deleted"));
      history.push(documentHistoryPath(document), { sidebarContext });
    }
  },
});

export const copyLinkToRevisionActionFactory = (revisionId: string) =>
  createAction({
    name: ({ t }) => t("Copy link"),
    analyticsName: "Copy link to revision",
    icon: <LinkIcon />,
    section: RevisionSection,
    perform: async ({ activeDocumentId, t }) => {
      if (!activeDocumentId) {
        return;
      }

      const document = stores.documents.get(activeDocumentId);
      if (!document) {
        return;
      }

      const url = urlify(documentHistoryPath(document, revisionId));

      copy(url, {
        format: "text/plain",
        onCopy: () => {
          toast.message(t("Link copied to clipboard"));
        },
      });
    },
  });

export const downloadRevisionAsHTMLActionFactory = (revisionId: string) =>
  createAction({
    name: ({ t }) => t("HTML"),
    analyticsName: "Download revision as HTML",
    section: RevisionSection,
    keywords: "html export",
    icon: <DownloadIcon />,
    iconInContextMenu: false,
    visible: ({ activeDocumentId }) =>
      !!activeDocumentId &&
      stores.policies.abilities(activeDocumentId).download,
    perform: async () => {
      const revision = stores.revisions.get(revisionId);
      await revision?.download(ExportContentType.Html);
    },
  });

export const downloadRevisionAsPDFActionFactory = (revisionId: string) =>
  createAction({
    name: ({ t }) => t("PDF"),
    analyticsName: "Download revision as PDF",
    section: RevisionSection,
    keywords: "export",
    icon: <DownloadIcon />,
    iconInContextMenu: false,
    visible: ({ activeDocumentId }) =>
      !!(
        activeDocumentId &&
        stores.policies.abilities(activeDocumentId).download &&
        env.PDF_EXPORT_ENABLED
      ),
    perform: ({ t }) => {
      const id = toast.loading(`${t("Exporting")}…`);
      const revision = stores.revisions.get(revisionId);
      return revision
        ?.download(ExportContentType.Pdf)
        .finally(() => id && toast.dismiss(id));
    },
  });

export const downloadRevisionAsMarkdownActionFactory = (revisionId: string) =>
  createAction({
    name: ({ t }) => t("Markdown"),
    analyticsName: "Download revision as Markdown",
    section: RevisionSection,
    keywords: "md markdown export",
    icon: <DownloadIcon />,
    iconInContextMenu: false,
    visible: ({ activeDocumentId }) =>
      !!activeDocumentId &&
      stores.policies.abilities(activeDocumentId).download,
    perform: async () => {
      const revision = stores.revisions.get(revisionId);
      await revision?.download(ExportContentType.Markdown);
    },
  });

export const downloadRevisionAsTextBundleActionFactory = (revisionId: string) =>
  createAction({
    name: ({ t }) => t("TextBundle"),
    analyticsName: "Download revision as TextBundle",
    section: RevisionSection,
    keywords: "textbundle textpack bear ulysses export",
    icon: <DownloadIcon />,
    iconInContextMenu: false,
    visible: ({ activeDocumentId }) =>
      !!activeDocumentId &&
      stores.policies.abilities(activeDocumentId).download,
    perform: async () => {
      const revision = stores.revisions.get(revisionId);
      await revision?.download(ExportContentType.TextBundle);
    },
  });

export const downloadRevisionAsWordActionFactory = (revisionId: string) =>
  createAction({
    name: ({ t }) => t("Word"),
    analyticsName: "Download revision as Word",
    section: RevisionSection,
    keywords: "docx word export",
    icon: <DownloadIcon />,
    iconInContextMenu: false,
    visible: ({ activeDocumentId }) =>
      !!activeDocumentId &&
      stores.policies.abilities(activeDocumentId).download,
    perform: async () => {
      const revision = stores.revisions.get(revisionId);
      await revision?.download(ExportContentType.Docx);
    },
  });

export const printRevisionActionFactory = (revisionId: string) =>
  createAction({
    name: ({ t }) => t("Print"),
    analyticsName: "Print revision",
    section: RevisionSection,
    icon: <PrintIcon />,
    iconInContextMenu: false,
    // Printing captures whatever is on screen, so it is only offered for the
    // revision currently being viewed.
    visible: (context) =>
      !!window.print && isViewingRevision(context, revisionId),
    perform: () => {
      setTimeout(window.print, 0);
    },
  });

export const exportRevisionActionFactory = (revisionId: string) =>
  createActionWithChildren({
    name: ({ t, isMenu }) => (isMenu ? t("Export") : t("Export revision")),
    analyticsName: "Export revision",
    section: RevisionSection,
    icon: <ExportIcon />,
    keywords: "download export",
    children: [
      downloadRevisionAsMarkdownActionFactory(revisionId),
      downloadRevisionAsHTMLActionFactory(revisionId),
      downloadRevisionAsTextBundleActionFactory(revisionId),
      downloadRevisionAsWordActionFactory(revisionId),
      downloadRevisionAsPDFActionFactory(revisionId),
      ActionSeparator,
      printRevisionActionFactory(revisionId),
    ],
  });

export const rootRevisionActions = [];
