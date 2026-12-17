import { observer } from "mobx-react";
import { EditIcon } from "outline-icons";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import styled from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import { IconTitleWrapper } from "@shared/components/Icon";
import useShare from "@shared/hooks/useShare";
import type CollectionModel from "~/models/Collection";
import { Action } from "~/components/Actions";
import Button from "~/components/Button";
import CenteredContent from "~/components/CenteredContent";
import Flex from "~/components/Flex";
import { headerMetaStyles } from "~/components/HeaderMeta";
import Heading from "~/components/Heading";
import CollectionIcon from "~/components/Icons/CollectionIcon";
import Scene from "~/components/Scene";
import Text from "~/components/Text";
import Time from "~/components/Time";
import Tooltip from "~/components/Tooltip";
import useMobile from "~/hooks/useMobile";
import usePolicy from "~/hooks/usePolicy";
import { collectionPath } from "~/utils/routeHelpers";
import Overview from "../Collection/components/Overview";
import { SearchAction } from "~/components/Sharing/components/Actions";
import { PublicShareMenu } from "~/menus/PublicShareMenu";

type Props = {
  collection: CollectionModel;
};

function SharedCollection({ collection }: Props) {
  const { t } = useTranslation();
  const { shareId, sharedTree, showLastUpdated } = useShare();
  const can = usePolicy(collection);
  const isMobile = useMobile();
  const hasSidebar = !!sharedTree?.children?.length;

  const editAction = (
    <Action>
      <Tooltip content={t("Edit collection")} shortcut="e" side="bottom">
        <Button
          as={Link}
          icon={<EditIcon />}
          to={{
            pathname: collectionPath(collection, "overview"),
          }}
          aria-label={t("Edit collection")}
          neutral
        >
          {isMobile ? null : t("Edit")}
        </Button>
      </Tooltip>
    </Action>
  );

  return (
    <Scene
      centered={false}
      textTitle={collection.displayName}
      left={<div />}
      title={
        <>
          <CollectionIcon collection={collection} expanded />
          &nbsp;{collection.displayName}
        </>
      }
      actions={
        <>
          <Action>
            <PublicShareMenu />
          </Action>
          {hasSidebar && <SearchAction />}
          {can.update ? editAction : null}
        </>
      }
    >
      <CenteredContent withStickyHeader>
        <Flex column>
          <CollectionHeading>
            <IconTitleWrapper>
              <CollectionIcon collection={collection} size={40} expanded />
            </IconTitleWrapper>
            {collection.displayName}
          </CollectionHeading>
          {!!shareId && showLastUpdated && !!collection.updatedAt ? (
            <SharedMeta type="tertiary">
              {t("Last updated")}{" "}
              <Time dateTime={collection.updatedAt} addSuffix />
            </SharedMeta>
          ) : null}
        </Flex>
        <Overview collection={collection} key={collection.id} readOnly />
      </CenteredContent>
    </Scene>
  );
}

const CollectionHeading = styled(Heading)`
  display: flex;
  align-items: center;
  position: relative;
  margin-left: 40px;

  ${breakpoint("tablet")`
    margin-left: 0;
  `}
`;

const SharedMeta = styled(Text)`
  ${headerMetaStyles}
`;

export const Collection = observer(SharedCollection);
