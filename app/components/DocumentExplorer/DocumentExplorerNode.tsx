import { observer } from "mobx-react";
import { CheckmarkIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import { s, ellipsis } from "@shared/styles";
import Flex from "~/components/Flex";
import Disclosure from "~/components/Sidebar/components/Disclosure";
import Text from "~/components/Text";

type Props = {
  /** Whether several nodes can be selected, which shows a checkbox. */
  multiple?: boolean;
  /** Whether this node is included in the selection through an ancestor. */
  included?: boolean;
  /** Whether this node is the chosen destination (committed pick via click or Enter). */
  selected: boolean;
  /** Whether this node is currently highlighted by pointer hover or keyboard navigation. */
  active: boolean;
  /** Inline style passed in by the virtualized list for absolute positioning. */
  style: React.CSSProperties;
  /** Whether this node's children are currently revealed in the tree. */
  expanded: boolean;
  /** Icon rendered before the title (document icon, emoji, or star). */
  icon?: React.ReactNode;
  /** Display title for the node. */
  title: string;
  /** Zero-based nesting depth, used to indent the node. */
  depth: number;
  /** Whether this node has descendants and should render a disclosure chevron. */
  hasChildren: boolean;
  /** Fired when the disclosure chevron is clicked to expand or collapse the node. */
  onDisclosureClick: (ev: React.MouseEvent) => void;
  /** Fired on pointer movement over the node; used to update the active highlight. */
  onPointerMove: (ev: React.MouseEvent) => void;
  /** Fired when the node is clicked to select it. */
  onClick: (ev: React.MouseEvent) => void;
  /** Fired when the node is double-clicked to submit the current selection. */
  onDoubleClick: (ev: React.MouseEvent) => void;
  /** Ref to the node element. */
  ref?: React.Ref<HTMLSpanElement>;
};

function DocumentExplorerNode({
  multiple,
  included,
  selected,
  active,
  style,
  expanded,
  icon,
  title,
  depth,
  hasChildren,
  onDisclosureClick,
  onPointerMove,
  onClick,
  onDoubleClick,
  ref,
}: Props) {
  const { t } = useTranslation();
  const DISCLOSURE = 24;
  const width = (depth + 2) * DISCLOSURE;

  return (
    <Node
      ref={ref}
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
      <Spacer width={width}>
        {hasChildren && (
          <StyledDisclosure
            expanded={expanded}
            onClick={onDisclosureClick}
            tabIndex={-1}
          />
        )}
      </Spacer>
      {multiple && (
        <NodeCheckbox checked={selected || !!included} included={included} />
      )}
      {icon}
      <Title>{title || t("Untitled")}</Title>
      {selected && !multiple && <SelectedIcon aria-hidden />}
    </Node>
  );
}

/**
 * The checkbox shown on each node when several can be selected. It is only
 * visual, the node itself has the selected state.
 *
 * @param props.checked Whether the node is selected.
 * @param props.included Whether the node is selected through an ancestor.
 * @returns the checkbox element.
 */
export function NodeCheckbox({
  checked,
  included,
}: {
  checked: boolean;
  included?: boolean;
}) {
  return (
    <Checkbox $checked={checked} $included={included} aria-hidden>
      {checked && <CheckmarkIcon size={16} />}
    </Checkbox>
  );
}

const Checkbox = styled.span<{ $checked: boolean; $included?: boolean }>`
  display: flex;
  align-items: center;
  justify-content: center;
  align-self: center;
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  margin: 0 6px 0 2px;
  border-radius: 4px;
  border: 2px solid
    ${(props) =>
      props.$checked ? props.theme.accent : props.theme.inputBorder};
  background: ${(props) => (props.$checked ? props.theme.accent : "none")};
  color: ${s("accentText")};
  opacity: ${(props) => (props.$included ? 0.5 : 1)};
`;

export const SelectedIcon = styled(CheckmarkIcon)`
  margin-left: auto;
`;

const Title = styled(Text)`
  ${ellipsis()}
  margin: 0 4px 0 4px;
  color: inherit;
`;

const StyledDisclosure = styled(Disclosure)`
  position: relative;
  left: auto;
  margin: 2px 0;

  &&[aria-expanded="true"]:not(:hover) {
    background: none;
  }
`;

const Spacer = styled(Flex)<{ width: number }>`
  flex-direction: row-reverse;
  flex-shrink: 0;
  width: ${(props) => props.width}px;
`;

export const Node = styled.span<{
  active: boolean;
  selected: boolean;
  style: React.CSSProperties;
}>`
  display: flex;
  user-select: none;
  overflow: hidden;
  font-size: 16px;
  width: ${(props) => props.style.width};
  color: ${s("text")};
  cursor: var(--pointer);
  padding: 12px;
  border-radius: 6px;
  background: ${(props) =>
    !props.selected && props.active && props.theme.listItemHoverBackground};

  svg {
    flex-shrink: 0;
  }

  &:focus {
    outline: none;
  }

  ${(props) =>
    props.selected &&
    `
      background: ${props.theme.accent};
      color: ${props.theme.white};

      svg {
        color: ${props.theme.white};
        fill: ${props.theme.white};
      }
    `}

  ${breakpoint("tablet")`
    padding: 4px;
    font-size: 15px;
  `}
`;

export default observer(DocumentExplorerNode);
