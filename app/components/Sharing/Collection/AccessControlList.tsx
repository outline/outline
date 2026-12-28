import { observer } from "mobx-react";
import { UserIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled, { useTheme } from "styled-components";
import Squircle from "@shared/components/Squircle";
import { s } from "@shared/styles";
import { CollectionPermission } from "@shared/types";
import type Collection from "~/models/Collection";
import type Share from "~/models/Share";
import { Avatar, GroupAvatar, AvatarSize } from "~/components/Avatar";
import InputMemberPermissionSelect from "~/components/InputMemberPermissionSelect";
import { InputSelectPermission } from "~/components/InputSelectPermission";
import Scrollable from "~/components/Scrollable";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import useMaxHeight from "~/hooks/useMaxHeight";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import type { Permission } from "~/types";
import { EmptySelectValue, OwnerSelectValue } from "~/types";
import { Separator, GroupMembersPopover } from "../components";
import { ListItem } from "../components/ListItem";
import { Placeholder } from "../components/Placeholder";
import { PublicAccess } from "./PublicAccess";
import Flex from "@shared/components/Flex";
import ButtonLink from "~/components/ButtonLink";
import { showErrorToast } from "../components/toasts";
import Logger from "~/utils/Logger";
import { toError } from "@shared/utils/error";

type Props = {
  /** Collection to which team members are supposed to be invited */
  collection: Collection;
  /** The existing share model, if any. */
  share: Share | null | undefined;
  /** Children to be rendered before the list of members */
  children?: React.ReactNode;
  /** List of users and groups that have been invited during the current editing session */
  invitedInSession: string[];
  /** Whether the popover is visible. */
  visible: boolean;
  /** Whether the share data is currently loading. */
  loading: boolean;
};

export const AccessControlList = observer(
  ({ collection, share, invitedInSession, visible, loading }: Props) => {
    const { memberships, groupMemberships } = useStores();
    const team = useCurrentTeam();
    const can = usePolicy(collection);
    const { t } = useTranslation();
    const theme = useTheme();
    const collectionId = collection.id;

    const groupMembershipsInCollection =
      groupMemberships.inCollection(collectionId);
    const membershipsInCollection = memberships.inCollection(collectionId);
    const hasMemberships =
      groupMembershipsInCollection.length > 0 ||
      membershipsInCollection.length > 0;
    const showLoading = !hasMemberships && loading;
    const missingUserCount = membershipsInCollection.filter(
      (membership) => !membership.user
    ).length;

    // Websocket events do not include users, so load them in bulk once the events stop.
    React.useEffect(() => {
      if (!visible || !missingUserCount) {
        return;
      }
      const timeout = setTimeout(() => {
        memberships.fetchAll({ id: collectionId }).catch((err) => {
          Logger.error("Failed to load collection members", toError(err));
        });
      }, 500);
      return () => clearTimeout(timeout);
    }, [visible, missingUserCount, memberships, collectionId]);

    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const publicAccessRef = React.useRef<HTMLDivElement | null>(null);
    const publicAccessHeight = publicAccessRef.current?.clientHeight || 0;
    const { maxHeight, calcMaxHeight } = useMaxHeight({
      elementRef: containerRef,
      maxViewportPercentage: 70,
      margin: 24,
    });

    React.useEffect(() => {
      calcMaxHeight();
    });

    const permissions = React.useMemo(
      () =>
        [
          {
            label: t("View only"),
            value: CollectionPermission.Read,
          },
          {
            label: t("Can edit"),
            value: CollectionPermission.ReadWrite,
          },
          {
            label: t("Manage"),
            value: CollectionPermission.Admin,
          },
          {
            divider: true,
            label: t("Remove"),
            value: EmptySelectValue,
          },
        ] as Permission[],
      [t]
    );

    // Owners are individual users, so the role is not offered for groups.
    const userPermissions = React.useMemo(
      () =>
        [
          ...permissions.slice(0, -1),
          {
            label: t("Owner"),
            value: OwnerSelectValue,
          },
          ...permissions.slice(-1),
        ] as Permission[],
      [t, permissions]
    );

    // Order owners first, then users added during the current session.
    const sortKey = (userId: string, name: string) =>
      (collection.ownerIds.includes(userId) ? "0" : "1") +
      (invitedInSession.includes(userId) ? "_" : "") +
      name;

    return (
      <Wrapper>
        <ScrollableContainer
          ref={containerRef}
          hiddenScrollbars
          style={{
            maxHeight: maxHeight ? maxHeight - publicAccessHeight : undefined,
          }}
        >
          <>
            <ListItem
              image={
                <Squircle color={theme.accent} size={AvatarSize.Medium}>
                  <UserIcon color={theme.accentText} size={16} />
                </Squircle>
              }
              title={t("All members")}
              subtitle={t("Everyone in the workspace")}
              actions={
                <div style={{ marginRight: -8 }}>
                  <InputSelectPermission
                    onChange={(
                      value: CollectionPermission | typeof EmptySelectValue
                    ) => {
                      void collection.save({
                        permission: value === EmptySelectValue ? null : value,
                      });
                    }}
                    disabled={!can.manageUsers}
                    value={collection?.permission}
                    labelHidden
                    nude
                    shrink
                  />
                </div>
              }
            />
            {showLoading ? (
              <Placeholder />
            ) : (
              <>
                {groupMembershipsInCollection
                  .filter((membership) => membership.group)
                  .sort((a, b) =>
                    (
                      (invitedInSession.includes(a.group.id) ? "_" : "") +
                      a.group.name
                    ).localeCompare(b.group.name)
                  )
                  .map((membership) => (
                    <ListItem
                      key={membership.id}
                      image={
                        <GroupAvatar
                          group={membership.group}
                          backgroundColor={theme.modalBackground}
                        />
                      }
                      title={membership.group.name}
                      subtitle={
                        <GroupMembersPopover group={membership.group}>
                          <StyledButtonLink>
                            {t("{{ count }} member", {
                              count: membership.group.memberCount,
                            })}
                          </StyledButtonLink>
                        </GroupMembersPopover>
                      }
                      actions={
                        <div style={{ marginRight: -8 }}>
                          <InputMemberPermissionSelect
                            permissions={permissions}
                            onChange={async (
                              permission:
                                | CollectionPermission
                                | typeof EmptySelectValue
                            ) => {
                              try {
                                if (permission === EmptySelectValue) {
                                  await groupMemberships.delete({
                                    collectionId: collection.id,
                                    groupId: membership.groupId,
                                  });
                                } else {
                                  await groupMemberships.create({
                                    collectionId: collection.id,
                                    groupId: membership.groupId,
                                    permission,
                                  });
                                }
                              } catch (err) {
                                showErrorToast(err);
                                return false;
                              }
                              return true;
                            }}
                            disabled={!can.manageUsers}
                            value={membership.permission}
                          />
                        </div>
                      }
                    />
                  ))}
                {membershipsInCollection
                  .filter((membership) => membership.user)
                  .sort((a, b) =>
                    sortKey(a.user.id, a.user.name).localeCompare(
                      sortKey(b.user.id, b.user.name)
                    )
                  )
                  .map((membership) => {
                    const isOwner = collection.ownerIds.includes(
                      membership.userId
                    );
                    const canBeOwner =
                      !!can.manageOwners &&
                      (membership.user.isAdmin || membership.user.isMember) &&
                      !membership.user.isSuspended;

                    return (
                      <ListItem
                        key={membership.id}
                        image={
                          <Avatar
                            model={membership.user}
                            size={AvatarSize.Medium}
                          />
                        }
                        title={membership.user.name}
                        subtitle={membership.user.email}
                        actions={
                          <div style={{ marginRight: -8 }}>
                            <InputMemberPermissionSelect
                              permissions={
                                isOwner || canBeOwner
                                  ? userPermissions
                                  : permissions
                              }
                              onChange={async (
                                permission:
                                  | CollectionPermission
                                  | typeof EmptySelectValue
                                  | typeof OwnerSelectValue
                              ) => {
                                try {
                                  if (permission === EmptySelectValue) {
                                    await memberships.delete({
                                      collectionId: collection.id,
                                      userId: membership.userId,
                                    });
                                  } else if (permission === OwnerSelectValue) {
                                    await memberships.create({
                                      collectionId: collection.id,
                                      userId: membership.userId,
                                      permission: CollectionPermission.Admin,
                                      owner: true,
                                    });
                                  } else {
                                    await memberships.create({
                                      collectionId: collection.id,
                                      userId: membership.userId,
                                      permission,
                                      owner: false,
                                    });
                                  }
                                } catch (err) {
                                  showErrorToast(err);
                                  return false;
                                }
                                return true;
                              }}
                              disabled={!can.manageUsers}
                              value={
                                isOwner
                                  ? OwnerSelectValue
                                  : membership.permission
                              }
                            />
                          </div>
                        }
                      />
                    );
                  })}
              </>
            )}
          </>
        </ScrollableContainer>
        {team.sharing && can.share && collection.sharing && visible && (
          <Sticky>
            {collection.members.length ? <Separator /> : null}
            <PublicAccess
              ref={publicAccessRef}
              collection={collection}
              share={share}
            />
          </Sticky>
        )}
      </Wrapper>
    );
  }
);

const StyledButtonLink = styled(ButtonLink)`
  color: ${s("textTertiary")};
  &:hover {
    text-decoration: underline;
  }
`;

const Wrapper = styled(Flex)`
  flex-direction: column;
`;

const ScrollableContainer = styled(Scrollable)`
  padding: 12px 24px;
  margin: -12px -24px;
`;

const Sticky = styled.div`
  background: ${s("menuBackground")};
  position: sticky;
  bottom: 0;
`;
