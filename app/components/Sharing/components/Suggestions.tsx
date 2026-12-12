import { isEmail } from "class-validator";
import { concat } from "es-toolkit/compat";
import { observer } from "mobx-react";
import { CheckmarkIcon, CloseIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { s, hover } from "@shared/styles";
import { stringToColor } from "@shared/utils/color";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import Group from "~/models/Group";
import type User from "~/models/User";
import ArrowKeyNavigation from "~/components/ArrowKeyNavigation";
import type { IAvatar } from "~/components/Avatar";
import { Avatar, GroupAvatar, AvatarSize } from "~/components/Avatar";
import ButtonLink from "~/components/ButtonLink";
import Empty from "~/components/Empty";
import Placeholder from "~/components/List/Placeholder";
import Scrollable from "~/components/Scrollable";
import useCurrentUser from "~/hooks/useCurrentUser";
import useMaxHeight from "~/hooks/useMaxHeight";
import useStores from "~/hooks/useStores";
import useThrottledCallback from "~/hooks/useThrottledCallback";
import { GroupMembersPopover } from "./GroupMembersPopover";
import { InviteFooterHeight } from "./InviteFooter";
import { InviteIcon, ListItem } from "./ListItem";
import { stopPropagation } from "~/utils/events";

type Suggestion = IAvatar & {
  id: string;
};

type Props = {
  /** The document being shared. */
  document?: Document;
  /** The collection being shared. */
  collection?: Collection;
  /** Whether to suggest the current user when sharing a document. */
  includeSelf?: boolean;
  /** Whether to only suggest users that can be owners, without groups. */
  ownersOnly?: boolean;
  /** The search query to filter users by. */
  query: string;
  /** A list of pending user ids that have not yet been invited. */
  pendingIds: string[];
  /** Callback to add a user to the pending list. */
  addPendingId: (id: string) => void;
  /** Callback to remove a user from the pending list. */
  removePendingId: (id: string) => void;
  /** Handles escape from suggestions list */
  onEscape?: (ev: React.KeyboardEvent<HTMLDivElement>) => void;
  /** Ref to the keyboard navigation container. */
  ref?: React.Ref<HTMLDivElement>;
};

export const Suggestions = observer(function Suggestions({
  document,
  collection,
  includeSelf,
  ownersOnly,
  query,
  pendingIds,
  addPendingId,
  removePendingId,
  onEscape,
  ref,
}: Props) {
  const neverRenderedList = React.useRef(false);
  const { users, groups } = useStores();
  const { t } = useTranslation();
  const user = useCurrentUser();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const { maxHeight } = useMaxHeight({
    elementRef: containerRef,
    maxViewportPercentage: 70,
    // Leave room for the invite footer, which shows while people are pending.
    margin: pendingIds.length ? 16 + InviteFooterHeight : 16,
  });

  const fetchUsersByQuery = useThrottledCallback(
    (searchQuery: string) => {
      void users.fetchPage({ query: searchQuery });
      void groups.fetchPage({ query: searchQuery });
    },
    250,
    undefined,
    {
      leading: true,
    }
  );

  const getSuggestionForEmail = React.useCallback(
    (email: string) => ({
      id: email,
      name: email,
      avatarUrl: "",
      color: stringToColor(email),
      initial: email[0].toUpperCase(),
      email: t("Invite to workspace"),
    }),
    [t]
  );

  const suggestions = React.useMemo(() => {
    const filtered: Suggestion[] = (
      document
        ? users
            .notInDocument(document.id, query)
            .filter((u) => includeSelf || u.id !== user.id)
        : collection
          ? users.notInCollection(collection.id, query)
          : users.activeOrInvited
    ).filter((u) => !u.isSuspended && (!ownersOnly || u.isAdmin || u.isMember));

    if (ownersOnly) {
      return filtered;
    }

    if (isEmail(query) && !users.getByEmail(query)) {
      filtered.push(getSuggestionForEmail(query));
    }

    return [
      ...(document
        ? groups.notInDocument(document.id, query)
        : collection
          ? groups.notInCollection(collection.id, query)
          : []),
      ...filtered,
    ];
    // The store collections listed below are observable dependencies, they
    // are what recompute the suggestions when the underlying data changes.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    getSuggestionForEmail,
    users,
    users.activeOrInvited,
    groups,
    groups.orderedData,
    document?.id,
    document?.members,
    collection?.id,
    user.id,
    includeSelf,
    ownersOnly,
    query,
    t,
  ]);

  const pending = React.useMemo(
    () =>
      pendingIds
        .map((id) =>
          isEmail(id)
            ? getSuggestionForEmail(id)
            : (users.get(id) ?? groups.get(id))
        )
        .filter(Boolean) as User[],
    [users, groups, getSuggestionForEmail, pendingIds]
  );

  React.useEffect(() => {
    fetchUsersByQuery(query);
  }, [query, fetchUsersByQuery]);

  function getListItemProps(suggestion: User | Group) {
    if (suggestion instanceof Group) {
      return {
        title: suggestion.name,
        subtitle: (
          <span onClick={stopPropagation}>
            <GroupMembersPopover group={suggestion}>
              <StyledButtonLink>
                {t("{{ count }} member", {
                  count: suggestion.memberCount,
                })}
              </StyledButtonLink>
            </GroupMembersPopover>
          </span>
        ),
        image: <GroupAvatar group={suggestion} />,
      };
    }
    return {
      title: suggestion.name,
      subtitle: suggestion.email
        ? suggestion.email
        : suggestion.isViewer
          ? t("Viewer")
          : t("Editor"),
      image: <Avatar model={suggestion} size={AvatarSize.Medium} />,
    };
  }

  const isEmpty = suggestions.length === 0;
  const showNoMatches = isEmpty && !!query;
  const pendingIdSet = new Set(pendingIds);
  const suggestionsWithPending = suggestions.filter(
    (u) => !pendingIdSet.has(u.id)
  );

  const { isFetching } = users.fetchPage.query({ query });
  if (isFetching && isEmpty && neverRenderedList.current) {
    return <Placeholder />;
  }

  neverRenderedList.current = false;

  return (
    <ScrollableContainer
      ref={containerRef}
      hiddenScrollbars
      style={{ maxHeight }}
    >
      <ArrowKeyNavigation
        ref={ref}
        onEscape={onEscape}
        aria-label={t("Suggestions for invitation")}
        items={concat(pending, suggestionsWithPending)}
      >
        {() => [
          ...pending.map((suggestion) => (
            <PendingListItem
              keyboardNavigation
              key={suggestion.id}
              {...getListItemProps(suggestion)}
              onClick={() => removePendingId(suggestion.id)}
              onKeyDown={(ev) => {
                if (ev.key === "Enter") {
                  ev.preventDefault();
                  ev.stopPropagation();
                  removePendingId(suggestion.id);
                }
              }}
              actions={
                <>
                  <InvitedIcon />
                  <RemoveIcon />
                </>
              }
            />
          )),
          pending.length > 0 &&
            (suggestionsWithPending.length > 0 || showNoMatches) && (
              <Separator key="separator" />
            ),
          ...suggestionsWithPending.map((suggestion) => (
            <ListItem
              keyboardNavigation
              key={suggestion.id}
              {...getListItemProps(suggestion as User)}
              onClick={() => addPendingId(suggestion.id)}
              onKeyDown={(ev) => {
                if (ev.key === "Enter") {
                  ev.preventDefault();
                  ev.stopPropagation();
                  addPendingId(suggestion.id);
                }
              }}
              actions={<InviteIcon />}
            />
          )),
          showNoMatches && (
            <Empty key="empty" style={{ marginTop: 22 }}>
              {t("No matches")}
            </Empty>
          ),
        ]}
      </ArrowKeyNavigation>
    </ScrollableContainer>
  );
});

const InvitedIcon = styled(CheckmarkIcon)`
  color: ${s("accent")};
`;

const RemoveIcon = styled(CloseIcon)`
  display: none;
`;

const PendingListItem = styled(ListItem)`
  &: ${hover} {
    ${InvitedIcon} {
      display: none;
    }

    ${RemoveIcon} {
      display: block;
    }
  }
`;

const Separator = styled.div`
  border-top: 1px dashed ${s("divider")};
  margin: 12px 0;
`;

const StyledButtonLink = styled(ButtonLink)`
  color: ${s("textTertiary")};
  &:hover {
    text-decoration: underline;
  }
`;

const ScrollableContainer = styled(Scrollable)`
  padding: 12px 24px;
  margin: -12px -24px;
`;
