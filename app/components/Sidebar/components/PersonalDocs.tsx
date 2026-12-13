import { noop } from "es-toolkit/compat";
import { observer } from "mobx-react";
import { DocumentIcon, PlusIcon } from "outline-icons";
import { useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useHistory } from "react-router-dom";
import styled, { css } from "styled-components";
import { PersonalCollectionId } from "@shared/constants";
import { s } from "@shared/styles";
import { UserPreference } from "@shared/types";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import { DocumentValidation } from "@shared/validations";
import { createAction } from "~/actions";
import { sortCollection } from "~/actions/definitions/collections";
import { DocumentSection } from "~/actions/sections";
import EditableTitle, { type RefHandle } from "~/components/EditableTitle";
import { ActionContextProvider } from "~/hooks/useActionContext";
import useBoolean from "~/hooks/useBoolean";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import useCurrentUser from "~/hooks/useCurrentUser";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import { useSyncSidebarContext } from "~/hooks/useSyncSidebarContext";
import { documentEditPath } from "~/utils/routeHelpers";
import { useDropToChangeCollection } from "../hooks/useDragAndDrop";
import CollectionLinkChildren from "./CollectionLinkChildren";
import Header from "./Header";
import Relative from "./Relative";
import SidebarAction from "./SidebarAction";
import SidebarContext, { type SidebarContextType } from "./SidebarContext";
import SidebarLink from "./SidebarLink";

/**
 * The sidebar section that shows the documents in the personal collection of
 * the current user.
 */
export const PersonalDocs = observer(function PersonalDocs() {
  const { collections, documents } = useStores();
  const { t } = useTranslation();
  const history = useHistory();
  const user = useCurrentUser();
  const team = useCurrentTeam();
  const can = usePolicy(team);
  const collection = collections.personal;
  const canCollection = usePolicy(collection);
  const canCreate = collection
    ? !!canCollection.createDocument
    : !!can.createPersonalCollection;
  const [isAddingNew, setIsAddingNew, closeAddingNew] = useBoolean();
  const [{ isOver, canDrop }, dropRef] = useDropToChangeCollection(
    collection,
    noop
  );
  const newTitleRef = useRef<RefHandle>(null);

  // Opens a temporary row with an editable title, the document is only
  // created once a title is submitted.
  const newDocAction = useMemo(
    () =>
      createAction({
        name: ({ t, isMenu }) => (isMenu ? t("New document") : t("New doc")),
        analyticsName: "New personal document",
        section: DocumentSection,
        icon: <PlusIcon />,
        keywords: "create personal private",
        visible: canCreate,
        perform: setIsAddingNew,
      }),
    [canCreate, setIsAddingNew]
  );
  const hasCollection = !!collection;
  const headerActions = useMemo(
    () => (hasCollection ? [newDocAction, sortCollection] : [newDocAction]),
    [hasCollection, newDocAction]
  );
  const activeModels = useMemo(
    () => (collection ? [collection] : undefined),
    [collection]
  );

  const handleNewDoc = useCallback(
    async (title: string) => {
      // The personal collection is created with the first document.
      const newDocument = await documents.create(
        {
          collectionId: collection?.id ?? PersonalCollectionId,
          title,
          fullWidth: user.getPreference(UserPreference.FullWidthDocuments),
          data: ProsemirrorDataHelper.getEmpty(),
        },
        { publish: true }
      );
      if (newDocument.collectionId) {
        const personal =
          collection ?? (await collections.fetch(newDocument.collectionId));
        personal.addDocument(newDocument);
      }
      history.push({
        pathname: documentEditPath(newDocument),
        state: { sidebarContext: "personal" },
      });
    },
    [collection, collections, documents, user, history]
  );

  const handleNewDocSubmit = useCallback(
    async (value: string) => {
      try {
        newTitleRef.current?.setIsEditing(false);
        await handleNewDoc(value);
        closeAddingNew();
      } catch (_err) {
        newTitleRef.current?.setIsEditing(true);
      }
    },
    [handleNewDoc, closeAddingNew]
  );

  const collectionId = collection?.id;
  useSyncSidebarContext(
    useCallback(
      (context: NonNullable<SidebarContextType>) => context === "personal",
      []
    ),
    useCallback(
      (activeDocumentId: string) =>
        collectionId &&
        documents.get(activeDocumentId)?.collectionId === collectionId
          ? "personal"
          : undefined,
      [documents, collectionId]
    )
  );

  if (!collection && !canCreate) {
    return null;
  }

  const newDocRow =
    isAddingNew && canCreate ? (
      <SidebarLink
        isActive={() => true}
        depth={0}
        icon={<DocumentIcon />}
        ellipsis={false}
        label={
          <EditableTitle
            title=""
            canUpdate
            isEditing
            placeholder={`${t("New doc")}…`}
            onCancel={closeAddingNew}
            onSubmit={handleNewDocSubmit}
            maxLength={DocumentValidation.maxTitleLength}
            ref={newTitleRef}
          />
        }
      />
    ) : null;

  return (
    <SidebarContext.Provider value="personal">
      <ActionContextProvider value={{ activeModels }}>
        <Section ref={dropRef} $isActiveDrop={isOver && canDrop}>
          <Header
            id="personal"
            title={t("Personal")}
            actions={headerActions}
            primaryAction={canCreate ? newDocAction : undefined}
          >
            <Relative>
              {collection ? (
                <CollectionLinkChildren
                  collection={collection}
                  expanded
                  childDepth={0}
                  prefetchDocument={documents.prefetchDocument}
                >
                  {newDocRow}
                </CollectionLinkChildren>
              ) : (
                newDocRow
              )}
              <SidebarAction action={newDocAction} depth={0} />
            </Relative>
          </Header>
        </Section>
      </ActionContextProvider>
    </SidebarContext.Provider>
  );
});

const Section = styled.div<{ $isActiveDrop?: boolean }>`
  display: flex;
  flex-direction: column;
  border-radius: 8px;
  transition: background 100ms ease-in-out;

  ${(props) =>
    props.$isActiveDrop &&
    css`
      background: ${s("sidebarActiveBackground")};
    `}
`;
