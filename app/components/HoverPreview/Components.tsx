import { transparentize } from "polished";
import styled, { css } from "styled-components";
import { s } from "@shared/styles";
import Text from "~/components/Text";

export const CARD_MARGIN = 10;

const NUMBER_OF_LINES = 10;

const sharedVars = css`
  --line-height: 1.6em;
`;

const StyledText = styled(Text)`
  margin-bottom: 0;
`;

export const Preview = styled.a`
  cursor: ${(props) => (props.as === "div" ? "default" : "var(--pointer)")};
  border-radius: 4px;
  box-shadow:
    0 30px 90px -20px rgba(0, 0, 0, 0.3),
    0 0 1px 1px rgba(0, 0, 0, 0.05);
  overflow: hidden;
  position: absolute;
  width: 375px;
`;

export const Title = styled(Text).attrs({ as: "h2", size: "large" })`
  margin-bottom: 4px;
  display: flex;
  align-items: flex-start;
  justify-content: flex-start;
  gap: 6px;
`;

export const Info = styled(StyledText).attrs(() => ({
  type: "tertiary",
  size: "xsmall",
}))`
  white-space: nowrap;
`;

export const Description = styled(StyledText)<{ $margin?: string }>`
  ${sharedVars}
  margin-top: ${(props) => props.$margin ?? "0.5em"};
  line-height: var(--line-height);
  max-height: calc(var(--line-height) * ${NUMBER_OF_LINES});
  overflow: hidden;
`;

export const Thumbnail = styled.img`
  object-fit: cover;
  height: 200px;
  background: ${s("menuBackground")};
`;

export const Label = styled(Text).attrs({ size: "xsmall", weight: "bold" })<{
  color?: string;
}>`
  border: 1px solid ${(props) => props.theme.divider};
  width: fit-content;
  border-radius: 2em;
  padding: 1px 8px 1px 20px;
  position: relative;
  flex-shrink: 0;

  &::after {
    content: "";
    position: absolute;
    left: 8px;
    top: 50%;
    transform: translateY(-50%);
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background-color: ${(props) =>
      props.color || props.theme.backgroundSecondary};
  }
`;

export const CardContent = styled.div`
  overflow: hidden;
  user-select: none;
`;

// &:after — gradient mask for overflow text
export const Card = styled.div<{ fadeOut?: boolean; $borderRadius?: string }>`
  ${sharedVars}
  backdrop-filter: blur(10px);
  background: ${s("menuBackground")};
  padding: 16px;
  font-size: 0.9em;
  position: relative;

  .placeholder,
  .heading-anchor {
    display: none;
  }

  // fills the gap between the card and pointer to avoid a dead zone
  &::before {
    content: "";
    position: absolute;
    top: -10px;
    left: 0;
    right: 0;
    height: 10px;
  }

  ${(props) =>
    props.fadeOut !== false
      ? `&:after {
          content: "";
          display: block;
          position: absolute;
          pointer-events: none;
          background: linear-gradient(
            90deg,
            ${transparentize(1, props.theme.menuBackground)} 0%,
            ${transparentize(1, props.theme.menuBackground)} 75%,
            ${props.theme.menuBackground} 90%
          );
          bottom: 0;
          left: 0;
          right: 0;
          height: var(--line-height);
          border-bottom: 16px solid ${props.theme.menuBackground};
          border-bottom-left-radius: 4px;
          border-bottom-right-radius: 4px;
        }`
      : ""}
`;

export const BreadcrumbContainer = styled.div`
  font-size: 12px;
  font-weight: 500;
  color: ${(props) => props.theme.textTertiary};
  margin-bottom: 4px;
  display: flex;
  align-items: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  /* Adds a subtle separator between path items */
  span:not(:last-child)::after {
    content: "/";
    margin: 0 4px;
    color: ${(props) => props.theme.divider};
  }
`;

export const Divider = styled.div`
  height: 1px;
  background: ${s("divider")};
  margin: 4px 0;
`;

export const MetadataRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 28px;
`;

export const MetadataLabel = styled(Text).attrs({
  type: "tertiary",
  size: "small",
})`
  flex-shrink: 0;
  min-width: 80px;
`;
