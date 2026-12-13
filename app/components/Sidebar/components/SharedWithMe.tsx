import fractionalIndex from "fractional-index";
import { reaction } from "mobx";
import { observer } from "mobx-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Pagination } from "@shared/constants";
import type GroupMembership from "~/models/GroupMembership";
import type UserMembership from "~/models/UserMembership";
import DelayedMount from "~/components/DelayedMount";
import Flex from "~/components/Flex";
import useCurrentUser from "~/hooks/useCurrentUser";
import usePaginatedRequest from "~/hooks/usePaginatedRequest";
import useStores from "~/hooks/useStores";
import { useDropToReorderUserMembership } from "../hooks/useDragAndDrop";
import DropCursor from "./DropCursor";
import GroupLink from "./GroupLink";
import Header from "./Header";
import PlaceholderCollections from "./PlaceholderCollections";
import Relative from "./Relative";
import SharedWithMeLink from "./SharedWithMeLink";
import SidebarContext, { groupSidebarContext } from "./SidebarContext";
import SidebarLink from "./SidebarLink";
import { useHistory } from "react-router-dom";
import { useLocationSidebarContext } from "~/hooks/useLocationSidebarContext";
import { patchLocation } from "~/utils/history";

function SharedWithMe() {
  const { ui, userMemberships, groupMemberships } = useStores();
  const { t } = useTranslation();
  const user = useCurrentUser();
  const history = useHistory();
  const locationSidebarContext = useLocationSidebarContext();
  const { documentMemberships, groupsWithDocumentMemberships } = user;

  usePaginatedRequest<GroupMembership>(groupMemberships.fetchAll);

  const { loading, next, end, error, page } =
    usePaginatedRequest<UserMembership>(userMemberships.fetchPage, {
      limit: Pagination.sidebarLimit,
    });

  // Drop to reorder document
  const [reorderProps, dropToReorderRef] = useDropToReorderUserMembership(() =>
    fractionalIndex(null, user.documentMemberships[0].index)
  );

  useEffect(() => {
    if (error) {
      toast.error(t("Could not load shared documents"));
    }
  }, [error, t]);

  // The active document is read in a reaction rather than during render, so
  // that the section does not re-render on every navigation.
  useEffect(() => {
    const isContextInSharedSection =
      locationSidebarContext === "shared" ||
      locationSidebarContext?.startsWith("group");

    if (isContextInSharedSection) {
      return;
    }

    return reaction(
      () => ui.activeDocumentId,
      (activeDocumentId) => {
        if (!activeDocumentId) {
          return;
        }

        const isActiveDocSharedDirectly = documentMemberships.find(
          (m) => m.pathToDocument(activeDocumentId).length > 0
        );

        if (isActiveDocSharedDirectly) {
          history.push(
            patchLocation(history.location, {
              state: {
                ...(history.location.state as Record<string, unknown>),
                sidebarContext: "shared",
              },
            })
          );

          return;
        }

        const groupWithActiveDocument = groupsWithDocumentMemberships.find(
          (group) =>
            group.documentMemberships.some(
              (m) => m.pathToDocument(activeDocumentId).length > 0
            )
        );

        if (groupWithActiveDocument) {
          history.push(
            patchLocation(history.location, {
              state: {
                ...(history.location.state as Record<string, unknown>),
                sidebarContext: groupSidebarContext(groupWithActiveDocument.id),
              },
            })
          );
        }
      },
      { fireImmediately: true }
    );
    // `history` is read imperatively, the sidebar context should only be
    // recalculated when the active document or memberships change.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    ui,
    locationSidebarContext,
    documentMemberships,
    groupsWithDocumentMemberships,
  ]);

  if (
    !user.documentMemberships.length &&
    !user.groupsWithDocumentMemberships.length
  ) {
    return null;
  }

  return (
    <SidebarContext.Provider value="shared">
      <Flex column>
        <Header id="shared" title={t("Shared with me")}>
          {user.groupsWithDocumentMemberships.map((group) => (
            <GroupLink key={group.id} group={group} />
          ))}
          <Relative>
            {reorderProps.isDragging && (
              <DropCursor
                isActiveDrop={reorderProps.isOverCursor}
                innerRef={dropToReorderRef}
                position="top"
              />
            )}
            {user.documentMemberships
              .slice(0, page * Pagination.sidebarLimit)
              .map((membership) => (
                <SharedWithMeLink key={membership.id} membership={membership} />
              ))}
            {!loading && !end && (
              <SidebarLink
                onClick={next}
                label={`${t("Show more")}…`}
                disabled={loading}
                depth={0}
              />
            )}
            {loading && (
              <Flex column>
                <DelayedMount>
                  <PlaceholderCollections />
                </DelayedMount>
              </Flex>
            )}
          </Relative>
        </Header>
      </Flex>
    </SidebarContext.Provider>
  );
}

export default observer(SharedWithMe);
