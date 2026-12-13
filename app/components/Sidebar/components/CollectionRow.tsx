import type { Location, LocationDescriptor } from "history";
import { observer } from "mobx-react";
import { PlusIcon } from "outline-icons";
import * as React from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { mergeRefs } from "react-merge-refs";
import type { match } from "react-router";
import styled from "styled-components";
import { s } from "@shared/styles";
import { isTouchDevice } from "@shared/utils/browser";
import { CollectionValidation, DocumentValidation } from "@shared/validations";
import type Collection from "~/models/Collection";
import EditableTitle, { type RefHandle } from "~/components/EditableTitle";
import Fade from "~/components/Fade";
import CollectionIcon from "~/components/Icons/CollectionIcon";
import NudeButton from "~/components/NudeButton";
import Tooltip from "~/components/Tooltip";
import useBoolean from "~/hooks/useBoolean";
import { ActionContextProvider } from "~/hooks/useActionContext";
import DropToImport from "./DropToImport";
import SidebarLink from "./SidebarLink";
import { StaticLink } from "./StaticLink";
import type { SidebarContextType } from "./SidebarContext";
import { useSidebarContext } from "./SidebarContext";
import { useSidebarNavigation } from "./SidebarNavigation";
import type { ActionWithChildren } from "~/types";

export type CollectionRowProps = {
  /** Collection model for the row. */
  collection: Collection;
  /** Indentation depth of the row. */
  depth?: number;

  /** Navigation target for the row. */
  to: LocationDescriptor;
  /** Click handler for the row. */
  onClick?: () => void;
  /** Called on click intent for prefetching. */
  onClickIntent?: () => void;
  /** Optional override for the active-match function. */
  isActiveOverride?: (
    match: match | null,
    location: Location<{ sidebarContext?: SidebarContextType }>
  ) => boolean;

  /** Icon displayed to the left of the label. Defaults to CollectionIcon. */
  icon?: React.ReactNode;

  /** Whether the row is expanded. Pass undefined to hide the disclosure. */
  expanded?: boolean;
  /** Called when the disclosure caret toggles expansion. */
  onDisclosureClick: (ev?: React.MouseEvent<HTMLElement>) => void;
  /** Imperative expand, used by the "+" button to auto-expand. */
  onExpand?: () => void;

  /** When true, the name renders as an EditableTitle. */
  canEdit?: boolean;
  /** Title displayed and edited when canEdit is true. */
  labelText?: string;
  /** Submit handler for the edited title. */
  onTitleChange?: (value: string) => Promise<void>;
  /** Forwarded ref to the EditableTitle so the container can trigger rename. */
  editableTitleRef?: React.Ref<RefHandle>;
  /** Notifies the container when the inline title's editing state changes. */
  onEditingChange?: (editing: boolean) => void;

  /** Context menu action for the row. */
  contextAction?: ActionWithChildren;
  /** Menu content rendered by the container; wrapped in Fade. */
  menu?: React.ReactNode;
  /** Whether the menu's action slot is visible (e.g. while the menu is open). */
  menuOpen?: boolean;

  /** When true, the "+" new-child button is rendered in the menu slot. */
  canCreateChild?: boolean;
  /** Submit handler for the inline new-child title input. */
  onCreateChild?: (title: string) => Promise<void>;
  /** Depth of the inline new-child SidebarLink. Defaults to one level below the row. */
  newChildDepth?: number;

  /** Ref forwarded to the outer Relative; for drag hover timers and keyboard navigation. */
  parentRef: React.RefObject<HTMLDivElement | null>;
  /** Drop target connector for "change collection" / reorder. */
  dropRef?: React.Ref<HTMLDivElement>;
  /** Whether the row is an active drop target (visual highlight). */
  isActiveDropTarget?: boolean;

  /**
   * Renders the content after the row (e.g. CollectionLinkChildren), given the
   * inline new document input to show above the child documents.
   */
  children: (newChild: React.ReactNode) => React.ReactNode;
};

function CollectionRow({
  collection,
  depth = 0,
  to,
  onClick,
  onClickIntent,
  isActiveOverride,
  icon,
  expanded,
  onDisclosureClick,
  onExpand,
  canEdit,
  labelText,
  onTitleChange,
  editableTitleRef,
  onEditingChange,
  contextAction,
  menu,
  menuOpen,
  canCreateChild,
  onCreateChild,
  newChildDepth,
  parentRef,
  dropRef,
  isActiveDropTarget,
  children,
}: CollectionRowProps) {
  const { t } = useTranslation();
  const sidebarContext = useSidebarContext();
  const [isEditing, setIsEditingState] = React.useState(false);
  const setIsEditing = React.useCallback(
    (editing: boolean) => {
      setIsEditingState(editing);
      onEditingChange?.(editing);
    },
    [onEditingChange]
  );
  const [isAddingNewChild, setIsAddingNewChild, closeAddingNewChild] =
    useBoolean();
  const newChildTitleRef = React.useRef<RefHandle>(null);

  const handleAddChild = React.useCallback(
    (ev: React.MouseEvent<HTMLButtonElement>) => {
      ev.preventDefault();
      setIsAddingNewChild();
      onExpand?.();
    },
    [setIsAddingNewChild, onExpand]
  );

  const handleNewChildSubmit = React.useCallback(
    async (value: string) => {
      if (!onCreateChild) {
        return;
      }
      try {
        newChildTitleRef.current?.setIsEditing(false);
        await onCreateChild(value);

        // Remove the input in the same paint as the new tree item.
        flushSync(closeAddingNewChild);
      } catch (_err) {
        newChildTitleRef.current?.setIsEditing(true);
      }
    },
    [onCreateChild, closeAddingNewChild]
  );

  const defaultIsActive = React.useCallback(
    (
      _m: match | null,
      location: Location<{ sidebarContext?: SidebarContextType }>
    ) => !!_m && location.state?.sidebarContext === sidebarContext,
    [sidebarContext]
  );

  const labelElement = canEdit ? (
    <EditableTitle
      title={labelText ?? collection.displayName}
      onSubmit={onTitleChange ?? (async () => undefined)}
      isEditing={isEditing}
      onEditing={setIsEditing}
      canUpdate={canEdit}
      maxLength={CollectionValidation.maxNameLength}
      ref={editableTitleRef}
    />
  ) : (
    collection.displayName
  );

  const iconElement = icon ?? (
    <CollectionIcon collection={collection} expanded={expanded} />
  );

  // Touch devices cannot hover to reveal the actions, so the new doc button
  // stays on screen in place of the other actions.
  const isTouch = isTouchDevice();
  const showCreateChild = isTouch && !!canCreateChild && !isEditing;
  const rowMenu = isTouch ? undefined : menu;

  const hasMenuContent = Boolean(rowMenu) || canCreateChild;
  const menuVisible = hasMenuContent && !isEditing;
  const menuElement = menuVisible ? (
    <Fade>
      {canCreateChild && (
        <Tooltip content={t("New doc")}>
          <NudeButton
            aria-label={t("New nested document")}
            onClick={handleAddChild}
          >
            <PlusIcon />
          </NudeButton>
        </Tooltip>
      )}
      {rowMenu}
    </Fade>
  ) : undefined;

  const mergedRef = React.useMemo(
    () =>
      mergeRefs<HTMLDivElement>(
        [parentRef, dropRef].filter(Boolean) as React.Ref<HTMLDivElement>[]
      ),
    [parentRef, dropRef]
  );

  const getNavigationItems = React.useCallback(
    () => [
      {
        id: collection.id,
        url: collection.path,
        title: collection.displayName,
        sidebarContext,
        collapsedChildren: expanded ? undefined : collection.sortedDocuments,
      },
    ],
    [collection, sidebarContext, expanded]
  );
  useSidebarNavigation(parentRef, getNavigationItems);

  const sidebarLinkElement = (
    <SidebarLink
      component={isEditing ? StaticLink : undefined}
      depth={depth}
      to={to}
      onClick={onClick}
      onClickIntent={onClickIntent}
      contextAction={contextAction}
      expanded={expanded}
      onDisclosureClick={onDisclosureClick}
      icon={iconElement}
      isActive={isActiveOverride ?? defaultIsActive}
      isActiveDrop={isActiveDropTarget}
      label={labelElement}
      ellipsis={!isEditing}
      exact={false}
      $showActions={menuOpen || showCreateChild}
      menu={menuElement}
    />
  );

  return (
    <ActionContextProvider
      value={{ activeModels: [collection], sidebarContext }}
    >
      <StickyRow ref={mergedRef}>
        <DropToImport collectionId={collection.id}>
          {sidebarLinkElement}
        </DropToImport>
        <StuckFade aria-hidden />
        <StuckShadow aria-hidden />
      </StickyRow>
      {children(
        isAddingNewChild && onCreateChild ? (
          <SidebarLink
            isActive={() => true}
            depth={newChildDepth ?? Math.max(depth + 1, 2)}
            ellipsis={false}
            label={
              <EditableTitle
                title=""
                canUpdate
                isEditing
                placeholder={`${t("New doc")}…`}
                onCancel={closeAddingNewChild}
                onSubmit={handleNewChildSubmit}
                maxLength={DocumentValidation.maxTitleLength}
                ref={newChildTitleRef}
              />
            }
          />
        ) : undefined
      )}
    </ActionContextProvider>
  );
}

// Keeps the collection visible while scrolling through its documents.
const StickyRow = styled.div`
  position: sticky;
  top: 0;
  z-index: 1;
  background: ${s("sidebarBackground")};
  container-type: scroll-state;
`;

// Softens the documents that scroll under the collection row while it is stuck.
const StuckFade = styled.div`
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  height: 20px;
  pointer-events: none;
  background: linear-gradient(${s("sidebarBackground")}, transparent);
  backdrop-filter: blur(2px);
  mask-image: linear-gradient(black, transparent);
  opacity: 0;
  transition: opacity 100ms ease-in-out;

  @container scroll-state(stuck: top) {
    opacity: 1;
  }
`;

// Redraws the scroll shadow, which the row's background covers while it is stuck.
const StuckShadow = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 1px;
  pointer-events: none;
  background: rgba(0, 0, 0, 0.1);
  opacity: 0;

  @container scroll-state(stuck: top) {
    opacity: 1;
  }
`;

export default observer(CollectionRow);
