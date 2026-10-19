import { observer } from "mobx-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import styled from "styled-components";
import { ellipsis, hover, s } from "@shared/styles";
import { RevisionHelper } from "@shared/utils/RevisionHelper";
import type Document from "~/models/Document";
import type Proposal from "~/models/Proposal";
import { Avatar, AvatarSize } from "~/components/Avatar";
import Item from "~/components/List/Item";
import Time from "~/components/Time";
import { useLocationSidebarContext } from "~/hooks/useLocationSidebarContext";
import { documentHistoryPath } from "~/utils/routeHelpers";
import { lineStyle } from "./EventListItem";
import { sourceSuffix } from "./utils";

type Props = {
  document: Document;
  item: Proposal;
};

/**
 * A pending proposal shown at the top of the document history timeline as a
 * future revision awaiting review.
 */
const ProposalListItem = ({ item, document, ...rest }: Props) => {
  const { t } = useTranslation();
  const location = useLocation();
  const sidebarContext = useLocationSidebarContext();
  const ref = useRef<HTMLAnchorElement>(null);

  // the time component tends to steal focus when clicked
  // ...so forward the focus back to the parent item
  const handleTimeClick = () => {
    ref.current?.focus();
  };

  const to = document.isDeleted
    ? undefined
    : {
        pathname: documentHistoryPath(
          document,
          RevisionHelper.proposalId(item.id)
        ),
        search: location.search,
        state: {
          sidebarContext,
          retainScrollPosition: true,
        },
      };

  return (
    <ProposalItem
      small
      exact
      to={to}
      title={item.title}
      image={<Avatar model={item.author} size={AvatarSize.Large} />}
      subtitle={
        <Meta>
          {t("Proposed by {{userName}}", { userName: item.author.name })}
          {sourceSuffix(item.sourceMetadata, t)} &middot;{" "}
          <Time
            dateTime={item.updatedAt}
            relative
            shorten
            addSuffix
            onClick={handleTimeClick}
          />
        </Meta>
      }
      ref={ref}
      {...rest}
    />
  );
};

const Meta = styled.div`
  ${ellipsis()}
`;

const ProposalItem = styled(Item)`
  border: 0;
  position: relative;
  margin: 8px 0;
  padding: 8px;
  border-radius: 8px;

  &:${hover},
  &:active,
  &:focus,
  &:focus-within {
    background: ${s("listItemHoverBackground")};
  }

  ${lineStyle}
`;

export default observer(ProposalListItem);
