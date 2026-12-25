import { ExpandedIcon } from "outline-icons";
import { ellipsis } from "polished";
import { Link } from "react-router-dom";
import styled, { css } from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import { depths, s, borderRadius } from "@shared/styles";
import Scrollable from "~/components/Scrollable";
import { fadeAndScaleIn } from "~/styles/animations";

type BaseMenuItemProps = {
  disabled?: boolean;
  $active?: boolean;
  $dangerous?: boolean;
};

const BaseMenuItemCSS = css<BaseMenuItemProps>`
  position: relative;
  display: flex;
  justify-content: flex-start;
  align-items: center;
  width: 100%;
  min-height: 32px;
  font-size: 16px;
  cursor: var(--pointer);
  user-select: none;
  white-space: nowrap;

  background: none;
  color: ${(props) =>
    props.disabled ? props.theme.textTertiary : props.theme.textSecondary};

  margin: 0;
  border: 0;
  border-radius: 4px;
  padding: 12px;

  ${(props) => props.disabled && "pointer-events: none;"}

  svg {
    flex-shrink: 0;
    opacity: ${(props) => (props.disabled ? ".5" : 1)};
  }

  &:focus-visible {
    outline: 0; // Disable default outline on Firefox
  }

  ${(props) =>
    props.$active &&
    !props.disabled &&
    `
    color: ${props.theme.accentText};
    background: ${props.$dangerous ? props.theme.danger : props.theme.accent};
    outline-color: ${
      props.$dangerous ? props.theme.danger : props.theme.accent
    };
    box-shadow: none;
    cursor: var(--pointer);

    svg:not([data-fixed-color]) {
      color: ${props.theme.accentText};
      fill: ${props.theme.accentText};
    }
  `}

  ${(props) =>
    !props.disabled &&
    `
      &[data-highlighted],
      &[data-state="open"],
      &:focus-visible,
      [data-radix-menu-content]:has([data-menu-filter-input]:focus)
        &[data-menu-filter-highlighted] {
        color: ${props.theme.accentText};
        background: ${props.$dangerous ? props.theme.danger : props.theme.accent};
        outline-color: ${
          props.$dangerous ? props.theme.danger : props.theme.accent
        };
        box-shadow: none;
        cursor: var(--pointer);

        svg:not([data-fixed-color]) {
          color: ${props.theme.accentText};
          fill: ${props.theme.accentText};
        }
      }
  `}

  ${breakpoint("tablet")`
    padding: 4px 12px;
    font-size: 14px;
  `}
`;

type MenuButtonProps = BaseMenuItemProps & {
  $dangerous?: boolean;
};

export const MenuButton = styled.button<MenuButtonProps>`
  ${BaseMenuItemCSS}
`;

export const MenuInternalLink = styled(Link)<BaseMenuItemProps>`
  ${BaseMenuItemCSS}
`;

export const MenuExternalLink = styled.a<BaseMenuItemProps>`
  ${BaseMenuItemCSS}
`;

export const MenuSubTrigger = styled.div<BaseMenuItemProps>`
  ${BaseMenuItemCSS}
  // Reserve space for the absolutely-positioned disclosure arrow so long
  // labels truncate before it rather than overlapping.
  padding-inline-end: 32px;
`;

export const MenuSeparator = styled.hr`
  margin: 6px 0;
`;

export const MenuLabel = styled.div`
  ${ellipsis()}
  flex-grow: 1;
  display: flex;
  align-items: center;
  gap: 4px;
`;

/**
 * The label of a menu item, with optional secondary text below it.
 *
 * @param props.label the label.
 * @param props.description the secondary text.
 * @returns the label element.
 */
export function MenuItemLabel({
  label,
  description,
}: {
  label: React.ReactNode;
  description?: string;
}) {
  if (!description) {
    return <MenuLabel>{label}</MenuLabel>;
  }

  return (
    <MenuLabelGroup>
      <MenuLabel>{label}</MenuLabel>
      <MenuDescription>{description}</MenuDescription>
    </MenuLabelGroup>
  );
}

const MenuLabelGroup = styled.div`
  flex-grow: 1;
  min-width: 0;
  padding: 4px 0;
  text-align: start;
`;

const MenuDescription = styled.div`
  margin-top: 2px;
  font-size: 0.875em;
  opacity: 0.75;
  white-space: normal;
`;

export const MenuHeader = styled.h3`
  font-size: 13px;
  font-weight: 500;
  color: ${s("sidebarText")};
  margin: 1em 12px 0.5em;
  user-select: none;

  // Remove the top margin when nothing visible is above the header, except in
  // the mobile drawer, which has less padding.
  ${breakpoint("tablet")`
    &:first-child:not([role="group"] > *),
    [data-menu-hidden]:first-child + &,
    [role="group"]:first-child > &:first-child,
    [data-menu-hidden]:first-child + [role="group"] > &:first-child {
      margin-top: 0;
    }
  `}
`;

export const MenuDisclosure = styled(ExpandedIcon)`
  transform: rotate(270deg);
  position: absolute;
  inset-inline-end: 8px;
  color: ${s("textTertiary")};

  [dir="rtl"] & {
    transform: rotate(90deg);
  }
`;

export const MenuIconWrapper = styled.span`
  width: 24px;
  height: 24px;
  margin-inline-end: 6px;
  margin-inline-start: -4px;
  color: ${s("textSecondary")};
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
`;

export const SelectedIconWrapper = styled.span`
  width: 24px;
  height: 24px;
  margin-inline-end: -6px;
  color: ${s("textSecondary")};
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
`;

export const MenuBadge = styled.span`
  font-size: 13px;
  color: currentColor;
  opacity: 0.5;
  margin-inline-start: 16px;
  flex-shrink: 0;
`;

export const MenuShortcut = styled.span`
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 12px;
  font-feature-settings: "cv08", "zero";
  color: currentColor;
  opacity: 0.5;
  margin-inline-start: 16px;
  flex-shrink: 0;
`;

type MenuContentProps = {
  maxHeightVar: string;
  transformOriginVar: string;
  /** The largest height of the menu, defaults to 85vh. */
  maxHeight?: string;
  /** Show the menu at once, without the opening animation. */
  $skipAnimation?: boolean;
};

export const MenuContent = styled(Scrollable).attrs<MenuContentProps>(
  (props) => ({
    // Fades the last item out at the bottom edge when the menu is scrollable.
    fadeTo: props.theme.menuBackground,
    bottomShadow: true,
  })
)<MenuContentProps>`
  z-index: ${depths.menu};
  min-width: 180px;
  max-width: 320px;
  min-height: 44px;
  max-height: ${({ maxHeight = "85vh", maxHeightVar }) =>
    `min(${maxHeight}, var(${maxHeightVar}))`};
  font-weight: normal;

  background: ${s("menuBackground")};
  box-shadow: ${s("menuShadow")};
  ${borderRadius(8)}
  // Vertical spacing comes from spacers rather than padding so that the bottom
  // fade, which is confined to the content box, can reach the menu's edge.
  padding: 0 6px;
  outline: none;

  &::before,
  &::after {
    content: "";
    display: block;
    height: 6px;
  }

  transform-origin: ${({ transformOriginVar }) => `var(${transformOriginVar})`};

  ${({ $skipAnimation }) =>
    !$skipAnimation &&
    css`
      &[data-state="open"] {
        animation: ${fadeAndScaleIn} 150ms ease-out;
      }
    `}

  @media print {
    display: none;
  }
`;
