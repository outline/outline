import { cloneDeep } from "es-toolkit/compat";
import type { History } from "history";
import { AllSelection } from "prosemirror-state";
import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHistory, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { Second } from "@shared/utils/time";
import Revision from "~/models/Revision";
import type { Editor as TEditor } from "~/editor";
import { useDocumentContext } from "~/components/DocumentContext";
import useStores from "~/hooks/useStores";
import { patchLocation } from "~/utils/history";

/** How long a restore may wait for the document to load and sync. */
const restoreTimeout = 10 * Second.ms;

interface RestoreLocationState {
  /** The time origin of the page load that made the request. */
  restore?: number;
  revisionId?: string;
}

interface UseRestoreRevisionOptions {
  /** Ref to the editor instance. */
  editorRef: React.RefObject<TEditor | null>;
  /** Replaces a selection in the editor with the content of a revision. */
  replaceSelection: (
    revision: Revision,
    selection: AllSelection
  ) => Promise<void> | undefined;
}

/**
 * Removes the request to restore a revision from the current history entry, so
 * that returning to the entry or reloading the page can not repeat it.
 *
 * @param history the history to read the request from.
 * @returns the id of the revision to restore, if it was requested just now.
 */
export function takeRestoreRequest(
  history: History<RestoreLocationState | undefined>
): string | undefined {
  const { restore, revisionId, ...state } = history.location.state ?? {};
  if (!restore) {
    return undefined;
  }

  // An entry that is returned to, or from an earlier page load, holds an old request.
  const isStale =
    history.action === "POP" || restore !== performance.timeOrigin;
  history.replace(patchLocation(history.location, { state }));
  return isStale ? undefined : revisionId;
}

/**
 * Restores the revision requested through the location state, once the
 * collaborative document is synced. The request is dropped when the document
 * is closed or does not sync in time.
 *
 * Must be called from an observer component.
 *
 * @param options the editor ref and the function that replaces its content.
 * @returns whether a restore is waiting, during which edits would be lost.
 */
export function useRestoreRevision({
  editorRef,
  replaceSelection,
}: UseRestoreRevisionOptions): boolean {
  const { t } = useTranslation();
  const { revisions } = useStores();
  const { hasSyncedOnce } = useDocumentContext();
  const history = useHistory<RestoreLocationState | undefined>();
  const location = useLocation<RestoreLocationState | undefined>();
  const [revisionId, setRevisionId] = useState<string>();

  const isRequested = !!location.state?.restore;
  const isReady =
    hasSyncedOnce && !!revisionId && !!revisions.get(revisionId)?.data;

  useEffect(() => {
    if (isRequested) {
      const requestedId = takeRestoreRequest(history);
      if (requestedId) {
        setRevisionId(requestedId);
      }
    }
  }, [isRequested, history]);

  const handleFailed = useEffectEvent(() => {
    setRevisionId(undefined);
    toast.error(t("The document could not be restored – please try again"));
  });

  const handleReady = useEffectEvent((id: string) => {
    setRevisionId(undefined);

    const revision = revisions.get(id);
    const editor = editorRef.current;
    if (!revision || !editor) {
      return;
    }

    // Replacing template variables modifies the data, so pass a copy.
    const { title, icon, color, data } = revision;
    void replaceSelection(
      new Revision({ title, icon, color, data: cloneDeep(data) }, revisions),
      new AllSelection(editor.view.state.doc)
    );
    toast.success(t("Document restored"));
  });

  useEffect(() => {
    if (!revisionId) {
      return;
    }
    if (isReady) {
      handleReady(revisionId);
      return;
    }

    let isActive = true;
    const handleError = () => {
      if (isActive) {
        handleFailed();
      }
    };
    const timeout = setTimeout(handleError, restoreTimeout);
    revisions.fetch(revisionId).catch(handleError);

    return () => {
      isActive = false;
      clearTimeout(timeout);
    };
  }, [revisionId, isReady, revisions]);

  return !!revisionId && !isReady;
}
