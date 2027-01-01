import { observer } from "mobx-react";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  useParams,
  Switch,
  Route,
  useHistory,
  useRouteMatch,
  useLocation,
  Redirect,
} from "react-router-dom";
import styled from "styled-components";
import { s } from "@shared/styles";
import { StatusFilter } from "@shared/types";
import type Collection from "~/models/Collection";
import type DocumentsStore from "~/stores/DocumentsStore";
import CenteredContent from "~/components/CenteredContent";
import { CollectionBreadcrumb } from "~/components/CollectionBreadcrumb";
import Heading from "~/components/Heading";
import CollectionIcon from "~/components/Icons/CollectionIcon";
import InputSearchPage from "~/components/InputSearchPage";
import PlaceholderList from "~/components/List/Placeholder";
import PaginatedDocumentList from "~/components/PaginatedDocumentList";
import PinnedDocuments from "~/components/PinnedDocuments";
import PlaceholderText from "~/components/PlaceholderText";
import Scene from "~/components/Scene";
import { editCollection } from "~/actions/definitions/collections";
import useCommandBarActions from "~/hooks/useCommandBarActions";
import { useTrackLastVisitedPath } from "~/hooks/useLastVisitedPath";
import { useLocationSidebarContext } from "~/hooks/useLocationSidebarContext";
import { usePinnedDocuments } from "~/hooks/usePinnedDocuments";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import { AuthorizationError, NotFoundError } from "~/utils/errors";
import {
  collectionEditPath,
  collectionPath,
  matchCollectionEdit,
  updateCollectionPath,
} from "~/utils/routeHelpers";
import Error404 from "../Errors/Error404";
import Actions from "./components/Actions";
import DropToImport from "./components/DropToImport";
import Empty from "./components/Empty";
import MembershipPreview from "./components/MembershipPreview";
import Navigation, { CollectionTab } from "./components/Navigation";
import Notices from "./components/Notices";
import Overview from "./components/Overview";
import { CollectionMeta } from "./components/CollectionMeta";
import { Header } from "./components/Header";
import usePersistedState from "~/hooks/usePersistedState";
import useCurrentUser from "~/hooks/useCurrentUser";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";

const CollectionScene = observer(function CollectionScene_() {
  const params = useParams<{ collectionSlug?: string }>();
  const history = useHistory();
  const match = useRouteMatch();
  const location = useLocation();
  const { t } = useTranslation();
  const user = useCurrentUser();
  const { documents, collections, shares, ui } = useStores();
  const [isFetched, setIsFetched] = useState(false);
  const currentPath = location.pathname;
  useTrackLastVisitedPath(currentPath);
  const sidebarContext = useLocationSidebarContext();
  const isEditRoute = match.path === matchCollectionEdit;

  const id = params.collectionSlug || "";
  const urlId = id.split("-").pop() ?? "";

  // Lookup by ID can return a private collection that an admin cannot read.
  const stored = collections.get(id);
  const can = usePolicy(stored);
  const collection = can.readDocument === false ? undefined : stored;
  const hasDescription = collection?.data
    ? !ProsemirrorDataHelper.isEmpty(collection.data)
    : false;

  const { pins, count } = usePinnedDocuments(urlId, collection?.id);

  const [collectionTab, setCollectionTab] = usePersistedState<CollectionTab>(
    `collection-tab:${collection?.id}`,
    hasDescription ? CollectionTab.Overview : CollectionTab.Recent,
    {
      listen: false,
    }
  );

  useEffect(() => {
    if (collection?.name) {
      const canonicalUrl = updateCollectionPath(match.url, collection);

      if (match.url !== canonicalUrl) {
        history.replace(canonicalUrl, history.location.state);
      }
    }
  }, [collection, collection?.name, history, id, match.url]);

  useEffect(() => {
    if (collection && !collection.isPersonal) {
      ui.setActiveCollection(collection.id);
    }

    return () => ui.setActiveCollection(undefined);
  }, [ui, collection]);

  useEffect(() => {
    async function fetchData() {
      try {
        await collections.fetch(id);
      } catch {
        // Shown as not found when the collection is missing from the store.
      } finally {
        setIsFetched(true);
      }
    }

    void fetchData();
    // Fetched once on mount, the slug in `id` also changes when the collection
    // is renamed which must not trigger a refetch.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (collection) {
      shares.fetchOne({ collectionId: collection.id }).catch((err) => {
        if (!(
          err instanceof AuthorizationError || err instanceof NotFoundError
        )) {
          throw err;
        }
      });
    }
  }, [shares, collection]);

  useCommandBarActions([editCollection], [ui.activeCollectionId ?? "none"]);

  if (!collection) {
    return isFetched ? <Error404 /> : <Loading />;
  }

  // A personal collection is only shown in the sidebar, it has no page.
  if (collection.isPersonal) {
    return <Error404 />;
  }

  const showOverview = can.update || hasDescription;

  return (
    <Scene
      centered={false}
      textTitle={collection.displayName}
      left={
        collection.isArchived ? (
          <CollectionBreadcrumb collection={collection} />
        ) : (
          <InputSearchPage
            source="collection"
            placeholder={`${t("Search in collection")}…`}
            label={t("Search in collection")}
            collectionId={collection.id}
          />
        )
      }
      title={
        <>
          <CollectionIcon collection={collection} expanded />
          &nbsp;{collection.displayName}
        </>
      }
      actions={
        <>
          {!collection.isPersonal && (
            <MembershipPreview collection={collection} />
          )}
          <Actions
            collection={collection}
            isEditing={isEditRoute}
            sidebarContext={sidebarContext}
          />
        </>
      }
    >
      <DropToImport
        accept={documents.importFileTypesAccept}
        disabled={!can.createDocument}
        collectionId={collection.id}
      >
        <CenteredContent withStickyHeader>
          <Notices collection={collection} />
          <Header
            collection={collection}
            isEditing={isEditRoute || !user?.separateEditMode}
          />
          <CollectionMeta collection={collection} />

          <PinnedDocuments
            pins={pins}
            placeholderCount={count}
            collapseKey={collection.id}
          />

          <Content>
            <Navigation
              collection={collection}
              onChangeTab={setCollectionTab}
              showOverview={showOverview}
              sidebarContext={sidebarContext}
            />
            <Switch>
              <Route path={collectionPath(collection)} exact>
                <Redirect
                  to={{
                    pathname: collectionPath(collection!, collectionTab),
                    state: { sidebarContext },
                  }}
                />
              </Route>
              <Route
                path={[
                  collectionPath(collection, CollectionTab.Overview),
                  collectionEditPath(collection),
                ]}
              >
                {showOverview ? (
                  <Overview
                    collection={collection}
                    readOnly={
                      !can.update || (!isEditRoute && !!user?.separateEditMode)
                    }
                  />
                ) : (
                  <Redirect
                    to={{
                      pathname: collectionPath(
                        collection,
                        CollectionTab.Recent
                      ),
                      state: { sidebarContext },
                    }}
                  />
                )}
              </Route>
              {collection.isEmpty ? (
                <Empty collection={collection} />
              ) : !collection.isArchived ? (
                <>
                  <Route
                    path={collectionPath(
                      collection,
                      CollectionTab.Alphabetical
                    )}
                  >
                    <PaginatedDocumentList
                      key="alphabetical"
                      documents={documents.alphabeticalInCollection(
                        collection.id
                      )}
                      fetch={documents.fetchAlphabetical}
                      options={{
                        collectionId: collection.id,
                      }}
                    />
                  </Route>
                  <Route path={collectionPath(collection, CollectionTab.Old)}>
                    <PaginatedDocumentList
                      key="old"
                      documents={documents.leastRecentlyUpdatedInCollection(
                        collection.id
                      )}
                      fetch={documents.fetchLeastRecentlyUpdated}
                      options={{
                        collectionId: collection.id,
                      }}
                    />
                  </Route>
                  <Route
                    path={collectionPath(collection, CollectionTab.Published)}
                  >
                    <PaginatedDocumentList
                      key="published"
                      documents={documents.recentlyPublishedInCollection(
                        collection.id
                      )}
                      fetch={documents.fetchRecentlyPublished}
                      options={{
                        collectionId: collection.id,
                      }}
                      showPublished
                    />
                  </Route>
                  <Route
                    path={collectionPath(collection, CollectionTab.Updated)}
                  >
                    <PaginatedDocumentList
                      key="updated"
                      documents={documents.recentlyUpdatedInCollection(
                        collection.id
                      )}
                      fetch={documents.fetchRecentlyUpdated}
                      options={{
                        collectionId: collection.id,
                      }}
                    />
                  </Route>
                  <Route
                    path={collectionPath(collection, CollectionTab.Popular)}
                  >
                    <PaginatedDocumentList
                      key="popular"
                      documents={documents.popularInCollection(collection.id)}
                      fetch={documents.fetchPopular}
                      options={{
                        collectionId: collection.id,
                      }}
                    />
                  </Route>
                  <Route
                    path={collectionPath(collection, CollectionTab.Recent)}
                    exact
                  >
                    <RecentDocuments
                      collection={collection}
                      documents={documents}
                    />
                  </Route>
                </>
              ) : (
                <Route
                  path={collectionPath(collection, CollectionTab.Recent)}
                  exact
                >
                  <PaginatedDocumentList
                    documents={documents.archivedInCollection(collection.id)}
                    fetch={documents.fetchPage}
                    options={{
                      collectionId: collection.id,
                      parentDocumentId: null,
                      sort: collection.sort.field,
                      direction: collection.sort.direction,
                      statusFilter: [StatusFilter.Archived],
                    }}
                    showParentDocuments
                  />
                </Route>
              )}
            </Switch>
          </Content>
        </CenteredContent>
      </DropToImport>
    </Scene>
  );
});

const Loading = () => (
  <CenteredContent>
    <Heading>
      <PlaceholderText height={35} />
    </Heading>
    <PlaceholderList count={5} />
  </CenteredContent>
);

const KeyedCollection = () => {
  const params = useParams<{ collectionSlug?: string }>();

  // Forced mount prevents animation of pinned documents when navigating
  // _between_ collections, speeds up perceived performance. Keyed without the
  // name, so that a rename does not remount.
  return <CollectionScene key={params.collectionSlug?.split("-").pop()} />;
};

const Content = styled.div`
  position: relative;
  background: ${s("background")};
`;

const RecentDocuments = observer(
  ({
    collection,
    documents,
  }: {
    collection: Collection;
    documents: DocumentsStore;
  }) => {
    useEffect(() => {
      void collection.fetchDocuments();
    }, [collection]);

    return (
      <PaginatedDocumentList
        documents={documents.rootInCollection(collection.id)}
        fetch={documents.fetchPage}
        options={{
          collectionId: collection.id,
          parentDocumentId: null,
          sort: collection.sort.field,
          direction: collection.sort.direction.toUpperCase(),
        }}
        showParentDocuments
      />
    );
  }
);

export default KeyedCollection;
