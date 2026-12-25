import { observer } from "mobx-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { ellipsis } from "@shared/styles";
import {
  Node as SearchResult,
  NodeCheckbox,
  SelectedIcon,
} from "./DocumentExplorerNode";
import Flex from "~/components/Flex";
import Text from "~/components/Text";

type Props = {
  /** Whether several results can be selected, which shows a checkbox. */
  multiple?: boolean;
  /** Whether this result is included in the selection through an ancestor. */
  included?: boolean;
  selected: boolean;
  active: boolean;
  style: React.CSSProperties;
  icon?: React.ReactNode;
  title: string;
  path?: string;

  onPointerMove: (ev: React.MouseEvent) => void;
  onClick: (ev: React.MouseEvent) => void;
  onDoubleClick: (ev: React.MouseEvent) => void;
};

function DocumentExplorerSearchResult({
  multiple,
  included,
  selected,
  active,
  style,
  icon,
  title,
  path,
  onPointerMove,
  onClick,
  onDoubleClick,
}: Props) {
  const { t } = useTranslation();

  return (
    <SearchResult
      selected={selected && !multiple}
      active={active}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      style={style}
      onPointerMove={onPointerMove}
      role="option"
      aria-selected={selected || !!included}
      aria-disabled={included || undefined}
    >
      {multiple && (
        <NodeCheckbox checked={selected || !!included} included={included} />
      )}
      {icon}
      <Flex>
        <Title>{title || t("Untitled")}</Title>
        <Path $selected={selected && !multiple} size="xsmall">
          {path}
        </Path>
      </Flex>
      {selected && !multiple && <SelectedIcon aria-hidden />}
    </SearchResult>
  );
}

const Title = styled(Text)`
  flex-shrink: 0;
  white-space: nowrap;
  margin: 0 4px 0 4px;
  color: inherit;
`;

const Path = styled(Text)<{ $selected: boolean }>`
  ${ellipsis()}
  padding-top: 2px;
  margin: 0 4px 0 8px;
  color: ${(props) =>
    props.$selected ? props.theme.white50 : props.theme.textTertiary};
`;

export default observer(DocumentExplorerSearchResult);
