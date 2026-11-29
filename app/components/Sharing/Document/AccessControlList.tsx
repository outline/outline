import { observer } from "mobx-react";
import { PadlockIcon, MoreIcon, QuestionMarkIcon } from "outline-icons";
import * as React from "react";
import { useTranslation, Trans } from "react-i18next";
import { Link } from "react-router-dom";
import styled, { useTheme } from "styled-components";
import Squircle from "@shared/components/Squircle";
import { s } from "@shared/styles";
import { CollectionPermission } from "@shared/types";
import type { Option } from "~/components/InputSelect";
import type Document from "~/models/Document";
import type Share from "~/models/Share";
import Flex from "~/components/Flex";
import CollectionIcon from "~/components/Icons/CollectionIcon";
import NudeButton from "~/components/NudeButton";
import TeamLogo from "~/components/TeamLogo";
import Scrollable from "~/components/Scrollable";
import Text from "~/components/Text";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import useCurrentUser from "~/hooks/useCurrentUser";
import useMaxHeight from "~/hooks/useMaxHeight";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import { Avatar, AvatarSize } from "../../Avatar";
import Tooltip from "../../Tooltip";
import { SectionHeading, Separator, SmallInputSelect } from "../components";
import { ListItem } from "../components/ListItem";
import { Placeholder } from "../components/Placeholder";
import DocumentMemberList from "./DocumentMemberList";
import PublicAccess from "./PublicAccess";

type Props = {
  /** The document being shared. */
  document: Document;
  /** List of users that have been invited during the current editing session */
  invitedInSession: string[];
  /** The existing share model, if any. */
  share: Share | null | undefined;
  /** The existing share parent model, if any. */
  sharedParent: Share | null | undefined;
  /** Callback fired when the popover requests to be closed. */
  onRequestClose: () => void;
  /** Whether the popover is visible. */
  visible: boolean;
  /** Whether the share data is currently loading. */
  loading: boolean;
};

export const AccessControlList = observer(
  ({
    document,
    invitedInSession,
    share,
    sharedParent,
    onRequestClose,
    visible,
    loading,
  }: Props) => {
    const { t } = useTranslation();
    const theme = useTheme();
    const collection = document.collection;
    const { documents, groupMemberships, users } = useStores();
    const collectionSharingDisabled = document.collection?.sharing === false;
    const team = useCurrentTeam();
    const user = useCurrentUser();
    const can = usePolicy(document);
    const canCollection = usePolicy(collection);
    const documentId = document.id;
    const ownerId = document.ownerId;
    const owner = ownerId ? users.get(ownerId) : undefined;

    React.useEffect(() => {
      if (ownerId && !owner) {
        void users.fetch(ownerId);
      }
    }, [ownerId, owner, users]);

    const containerRef = React.useRef<HTMLDivElement | null>(null);
    const publicAccessRef = React.useRef<HTMLDivElement | null>(null);
    const publicAccessHeight = publicAccessRef.current?.clientHeight || 0;
    const { maxHeight, calcMaxHeight } = useMaxHeight({
      elementRef: containerRef,
      maxViewportPercentage: 45,
      margin: 24,
    });

    // The current user is listed with the members when they have a membership.
    const isMember = document.members.some((member) => member.id === user.id);
    const isRestrictionInherited = !!document.restrictionSourceId;
    const restrictionSource = document.restrictionSourceId
      ? documents.get(document.restrictionSourceId)
      : undefined;
    const isParentRestricted =
      isRestrictionInherited ||
      !!(
        document.parentDocumentId &&
        documents.get(document.parentDocumentId)?.isPrivate
      );

    const handleAccessChange = React.useCallback(
      async (value: string) => {
        await document.save({ isPrivate: value === "private" });
      },
      [document]
    );

    const accessOptions: Option[] = React.useMemo(
      () => [
        {
          type: "item" as const,
          label: t("Restricted"),
          value: "private",
        },
        {
          type: "item" as const,
          label: isParentRestricted
            ? isRestrictionInherited
              ? t("Restricted")
              : t("Access inherited")
            : t("Everyone in collection"),
          value: "inherited",
        },
      ],
      [t, isParentRestricted, isRestrictionInherited]
    );

    const hasMemberships =
      groupMemberships.inDocument(documentId)?.length > 0 ||
      document.members.length > 0;
    const showLoading = !hasMemberships && loading;

    React.useEffect(() => {
      calcMaxHeight();
    });

    return (
      <Wrapper>
        <ScrollableContainer
          ref={containerRef}
          hiddenScrollbars
          style={{
            maxHeight: maxHeight ? maxHeight - publicAccessHeight : undefined,
          }}
        >
          {!document.isDraft && !collection?.isPersonal && can.manageUsers && (
            <>
              <ListItem
                image={
                  collection?.isPrivate ? (
                    <Squircle
                      color={collection.color ?? theme.textTertiary}
                      size={AvatarSize.Medium}
                    >
                      <CollectionIcon
                        collection={collection}
                        color="white"
                        size={16}
                      />
                    </Squircle>
                  ) : document.isPrivate ? (
                    <Squircle
                      color={theme.textTertiary}
                      size={AvatarSize.Medium}
                    >
                      <PadlockIcon color={theme.white} size={16} />
                    </Squircle>
                  ) : (
                    <TeamLogo model={team} size={AvatarSize.Medium} />
                  )
                }
                title={
                  <SmallInputSelect
                    options={accessOptions}
                    value={
                      document.isPrivate && !isRestrictionInherited
                        ? "private"
                        : "inherited"
                    }
                    onChange={handleAccessChange}
                    label={t("Access")}
                    labelHidden
                    short
                    disabled={!can.manageUsers || isRestrictionInherited}
                    nude
                  />
                }
                subtitle={
                  isRestrictionInherited ? (
                    <Trans
                      defaults="Access managed by <link>{{ documentTitle }}</link>"
                      values={{
                        documentTitle:
                          restrictionSource?.displayTitle ?? t("parent"),
                      }}
                      components={{
                        link: (
                          <StyledLink
                            to={
                              restrictionSource?.path ??
                              `/doc/${document.restrictionSourceId}`
                            }
                          />
                        ),
                      }}
                    />
                  ) : document.isPrivate ? (
                    t("Only invited users can access")
                  ) : collection?.isPrivate ? (
                    t("Members of {{ itemName }} can access", {
                      itemName: collection?.name,
                    })
                  ) : (
                    t("All members of {{ itemName }}", {
                      itemName: team.name,
                    })
                  )
                }
                actions={
                  document.isPrivate || collection?.isPrivate ? null : (
                    <AccessTooltip content={t("Inherited from collection")}>
                      {collection?.permission === CollectionPermission.Read
                        ? t("View only")
                        : t("Can edit")}
                    </AccessTooltip>
                  )
                }
              />
            </>
          )}
          {document.isDraft ? (
            <>
              <SectionHeading>{t("People with access")}</SectionHeading>
              <ListItem
                image={<Avatar model={document.createdBy} />}
                title={document.createdBy?.name}
                actions={
                  <AccessTooltip content={t("Created the document")}>
                    {t("Can edit")}
                  </AccessTooltip>
                }
              />
              {showLoading ? (
                <Placeholder />
              ) : (
                <DocumentMemberList
                  document={document}
                  invitedInSession={invitedInSession}
                />
              )}
            </>
          ) : collection && canCollection.readDocument ? (
            <>
              {collection.isPersonal && !isMember && (
                <ListItem
                  image={<Avatar model={user} />}
                  title={user.name}
                  subtitle={t("You have full access")}
                />
              )}
              {(showLoading || hasMemberships) && (
                <SectionHeading>{t("People with access")}</SectionHeading>
              )}
              {showLoading ? (
                <Placeholder />
              ) : (
                <DocumentMemberList
                  document={document}
                  invitedInSession={invitedInSession}
                />
              )}
            </>
          ) : (
            <>
              {owner && (
                <ListItem
                  image={<Avatar model={owner} />}
                  title={owner.name}
                  subtitle={t("Owner")}
                  actions={
                    <AccessTooltip
                      content={t("This document is in their personal space")}
                    >
                      {t("Can edit")}
                    </AccessTooltip>
                  }
                />
              )}
              {showLoading ? (
                <Placeholder />
              ) : (
                <DocumentMemberList
                  document={document}
                  invitedInSession={invitedInSession}
                />
              )}
              {!ownerId && (
                <ListItem
                  image={
                    <Squircle color={theme.accent} size={AvatarSize.Medium}>
                      <MoreIcon color={theme.accentText} size={16} />
                    </Squircle>
                  }
                  title={t("Other people")}
                  subtitle={t("Other workspace members may have access")}
                  actions={
                    <AccessTooltip
                      content={t(
                        "This document may be shared with more workspace members through a parent document or collection you do not have access to"
                      )}
                    />
                  }
                />
              )}
            </>
          )}
        </ScrollableContainer>
        {team.sharing && can.share && !collectionSharingDisabled && visible && (
          <Sticky>
            {document.members.length ? <Separator /> : null}
            <PublicAccess
              ref={publicAccessRef}
              document={document}
              share={share}
              sharedParent={sharedParent}
              onRequestClose={onRequestClose}
            />
          </Sticky>
        )}
      </Wrapper>
    );
  }
);

const AccessTooltip = ({
  children,
  content,
}: {
  children?: React.ReactNode;
  content?: string;
}) => {
  const { t } = useTranslation();

  return (
    <Flex align="center" gap={2}>
      <Text type="secondary" size="small">
        {children}
      </Text>
      <Tooltip content={content ?? t("Access inherited from collection")}>
        <NudeButton size={18}>
          <QuestionMarkIcon size={18} />
        </NudeButton>
      </Tooltip>
    </Flex>
  );
};

const Wrapper = styled(Flex)`
  flex-direction: column;
`;

const Sticky = styled.div`
  background: ${s("menuBackground")};
  position: sticky;
  bottom: 0;
`;

const StyledLink = styled(Link)`
  color: ${s("textTertiary")};
  text-decoration: underline;
`;

const ScrollableContainer = styled(Scrollable)`
  padding: 12px 24px;
  margin: -12px -24px;
`;
