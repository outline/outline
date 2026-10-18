import isEqual from "fast-deep-equal";
import { orderBy } from "es-toolkit/compat";
import { observer } from "mobx-react";
import queryString from "query-string";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useHistory, useRouteMatch } from "react-router-dom";
import { Pagination } from "@shared/constants";
import { RevisionHelper } from "@shared/utils/RevisionHelper";
import Revision from "~/models/Revision";
import Empty from "~/components/Empty";
import PaginatedEventList from "./PaginatedEventList";
import {
  COMPARE_TO_PREVIOUS,
  HighlightChangesControl,
} from "./HighlightChangesControl";
import useKeyDown from "~/hooks/useKeyDown";
import { useLocationSidebarContext } from "~/hooks/useLocationSidebarContext";
import useQuery from "~/hooks/useQuery";
import useStores from "~/hooks/useStores";
import {
  documentHistoryPath,
  documentPath,
  matchDocumentHistory,
} from "~/utils/routeHelpers";
import { isTruthyQueryValue } from "~/utils/urls";
import Sidebar from "../SidebarLayout";
import useMobile from "~/hooks/useMobile";
import usePersistedState from "~/hooks/usePersistedState";
import Scrollable from "~/components/Scrollable";
import Flex from "@shared/components/Flex";

const DocumentEvents = [
  "documents.publish",
  "documents.unpublish",
  "documents.archive",
  "documents.unarchive",
  "documents.delete",
  "documents.restore",
  "documents.add_user",
  "documents.remove_user",
  "documents.move",
];

function History() {
  const { events, documents, proposals, revisions } = useStores();
  const { t } = useTranslation();
  const match = useRouteMatch<{ documentSlug: string }>();
  const historyMatch = useRouteMatch<{ revisionId?: string }>({
    path: matchDocumentHistory,
  });
  const history = useHistory();
  const query = useQuery();
  const sidebarContext = useLocationSidebarContext();
  const document = documents.get(match.params.documentSlug);
  const [revisionsOffset, setRevisionsOffset] = React.useState(0);
  const [eventsOffset, setEventsOffset] = React.useState(0);
  const isMobile = useMobile();
  const [compareTo, setCompareTo] = React.useState(
    () => query.get("compareTo") ?? COMPARE_TO_PREVIOUS
  );

  const [defaultShowChanges, setDefaultShowChanges] =
    usePersistedState<boolean>("history-show-changes", true);

  const searchParams = new URLSearchParams(history.location.search);
  const [showChanges, setShowChanges] = React.useState(
    isTruthyQueryValue(searchParams.get("changes")) || defaultShowChanges
  );

  const updateLocation = React.useCallback(
    (changes: Record<string, string | null>) => {
      const params = new URLSearchParams(history.location.search);

      Object.entries(changes).forEach(([key, value]) => {
        if (value === null) {
          params.delete(key);
        } else {
          params.set(key, value);
        }
      });

      const search = params.toString();
      history.replace({
        pathname: history.location.pathname,
        search: search ? `?${search}` : "",
        state: history.location.state,
      });
    },
    [history]
  );

  // Handler for toggling the "Show Changes" switch, updating state and URL parameter
  const handleShowChangesToggle = React.useCallback(
    (checked: boolean) => {
      setShowChanges(checked);
      setDefaultShowChanges(checked);
      if (checked) {
        updateLocation({ changes: "true" });
      } else {
        setCompareTo(COMPARE_TO_PREVIOUS);
        updateLocation({ changes: null, compareTo: null });
      }
    },
    [updateLocation, setDefaultShowChanges]
  );

  const selectedRevisionId = historyMatch?.params.revisionId;

  // Reset "Compare to" when the user clicks a different revision in the list,
  // but not on initial mount (which would break deep links with ?compareTo=…)
  const prevSelectedRef = React.useRef(selectedRevisionId);
  React.useEffect(() => {
    if (prevSelectedRef.current !== selectedRevisionId) {
      prevSelectedRef.current = selectedRevisionId;
      setCompareTo(COMPARE_TO_PREVIOUS);
      updateLocation({ compareTo: null });
    }
  }, [selectedRevisionId, updateLocation]);

  // Ensure that the URL parameter is in sync with the persisted state on mount
  React.useEffect(() => {
    if (defaultShowChanges) {
      updateLocation({ changes: "true" });
    }
  }, [defaultShowChanges, updateLocation]);

  const fetchHistory = React.useCallback(async () => {
    if (!document) {
      return [];
    }

    const limit = Pagination.defaultLimit;
    const [revisionsPage, eventsPage] = await Promise.all([
      revisions.fetchPage({
        documentId: document.id,
        offset: revisionsOffset,
        limit,
      }),
      events.fetchPage({
        events: DocumentEvents,
        documentId: document.id,
        offset: eventsOffset,
        limit,
      }),
    ]);

    const pageEvents = orderBy(
      [...revisionsPage, ...eventsPage],
      "createdAt",
      "desc"
    ).slice(0, limit);

    const revisionsInPage = pageEvents.filter(
      (item) => item instanceof Revision
    ).length;
    setRevisionsOffset(revisionsOffset + revisionsInPage);
    setEventsOffset(eventsOffset + (pageEvents.length - revisionsInPage));
    return pageEvents;
  }, [document, revisions, events, revisionsOffset, eventsOffset]);

  const revisionEvents = React.useMemo(() => {
    if (!document) {
      return [];
    }

    const latestRevisionId = RevisionHelper.latestId(document.id);
    return revisions
      .getByDocumentId(document.id)
      .filter((revision: Revision) => revision.id !== latestRevisionId)
      .slice(0, revisionsOffset);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [document, revisions.orderedData, revisionsOffset]);

  // The revisions list is lightweight and omits document content, so load the
  // content of the latest revision on demand to compare it against the current
  // document below.
  const latestRevisionEvent = revisionEvents[0];
  const latestRevision = latestRevisionEvent
    ? revisions.get(latestRevisionEvent.id)
    : undefined;

  React.useEffect(() => {
    if (latestRevision && !latestRevision.data) {
      void revisions.fetch(latestRevision.id);
    }
  }, [revisions, latestRevision]);

  // Whether the current document has unsaved changes beyond its latest
  // revision, in which case a "Current version" entry is shown. Computed in the
  // render body (rather than the memo below) so the observer re-evaluates it
  // once the lazily-loaded revision content arrives. The content-aware check is
  // deferred until the content has loaded to avoid showing an entry that would
  // then vanish.
  const isDocUpdated =
    !!latestRevision &&
    !!document &&
    (latestRevision.title !== document.title ||
      (!!latestRevision.data && !isEqual(latestRevision.data, document.data)));

  // The entry for the current content, the top revision only once it is known to match.
  const currentRevisionId =
    isDocUpdated || !latestRevision?.data || latestRevision.deletedAt
      ? "latest"
      : latestRevision.id;

  const handleCompareToChange = React.useCallback(
    (value: string) => {
      const changes = {
        compareTo: value === COMPARE_TO_PREVIOUS ? null : value,
      };
      setCompareTo(value);

      if (selectedRevisionId || !document || document.isDeleted) {
        updateLocation(changes);
        return;
      }

      // With no revision selected, compare against the current version.
      prevSelectedRef.current = currentRevisionId;
      history.push({
        pathname: documentHistoryPath(document, currentRevisionId),
        search: queryString.stringify(
          { ...queryString.parse(history.location.search), ...changes },
          { skipNull: true }
        ),
        state: { sidebarContext, retainScrollPosition: true },
      });
    },
    [
      currentRevisionId,
      document,
      history,
      selectedRevisionId,
      sidebarContext,
      updateLocation,
    ]
  );

  const nonRevisionEvents = React.useMemo(
    () =>
      document
        ? events.getByDocumentId(document.id).slice(0, eventsOffset)
        : [],
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [document, events.orderedData, eventsOffset]
  );

  // Pending proposals are future revisions, so they are loaded separately from
  // the paginated past history and pinned above it.
  const documentId = document?.id;
  React.useEffect(() => {
    if (documentId) {
      void proposals.fetchPage({ documentId });
    }
  }, [proposals, documentId]);

  const pendingProposals = React.useMemo(
    () =>
      documentId
        ? proposals
            .getByDocumentId(documentId)
            .filter((proposal) => proposal.pendingPatches.length > 0)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [documentId, proposals.orderedData]
  );

  const items = React.useMemo(() => {
    const merged = orderBy(
      [...revisionEvents, ...nonRevisionEvents],
      "createdAt",
      "desc"
    );

    if (isDocUpdated && document) {
      const createdById = document.updatedBy?.id ?? "";
      merged.unshift(
        new Revision(
          {
            id: RevisionHelper.latestId(document.id),
            createdAt: document.updatedAt,
            createdById,
            collaboratorIds: [createdById],
          },
          revisions
        )
      );
    }

    // Proposals are future revisions, so they sit above the current version
    // regardless of when they were created.
    return [...pendingProposals, ...merged];
  }, [
    revisions,
    document,
    revisionEvents,
    nonRevisionEvents,
    pendingProposals,
    isDocUpdated,
  ]);

  const onCloseHistory = React.useCallback(() => {
    if (isMobile) {
      // Allow closing the history drawer on mobile to view revision content
      return;
    }
    if (document) {
      history.push({
        pathname: documentPath(document),
        state: { sidebarContext },
      });
    } else {
      history.goBack();
    }
  }, [history, document, sidebarContext, isMobile]);

  useKeyDown("Escape", onCloseHistory);

  return (
    <Sidebar title={t("History")} onClose={onCloseHistory} scrollable={false}>
      <HighlightChangesControl
        showChanges={showChanges}
        onShowChangesToggle={handleShowChangesToggle}
        items={items}
        document={document}
        selectedRevisionId={selectedRevisionId ?? currentRevisionId}
        compareTo={compareTo}
        onCompareToChange={handleCompareToChange}
      />
      <Scrollable hiddenScrollbars topShadow>
        {document ? (
          <PaginatedEventList
            aria-label={t("History")}
            fetch={fetchHistory}
            items={items}
            document={document}
            empty={
              <Flex
                align="center"
                justify="center"
                style={{
                  // When there are no items, drawer renders with a minimum height
                  // and that height is retained when items are fetched and re-rendered.
                  // To circumvent this, we force some `minHeight` here.
                  minHeight: isMobile ? "70vh" : undefined,
                  height: "100%",
                }}
                auto
              >
                <Empty>{t("No history yet")}</Empty>
              </Flex>
            }
          />
        ) : null}
      </Scrollable>
    </Sidebar>
  );
}

export default observer(History);
