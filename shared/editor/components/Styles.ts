import { lighten, mix, transparentize } from "polished";
import type { DefaultTheme } from "styled-components";
import styled, { css, keyframes } from "styled-components";
import { HEADER_HEIGHT } from "../../constants";
import { breakpoints, hover } from "../../styles";
import { light } from "../../styles/theme";
import { blendColors } from "../../utils/color";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import { videoStyle } from "./Video";

export type Props = {
  $rtl: boolean;
  readOnly?: boolean;
  readOnlyWriteCheckboxes?: boolean;
  commenting?: boolean;
  staticHTML?: boolean;
  editorStyle?: React.CSSProperties;
  grow?: boolean;
  theme: DefaultTheme;
  userId?: string;
};

export const fadeIn = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`;

/** A file that is added to the document scales in. */
const uploadScaleIn = keyframes`
  from { transform: scale(0.98); }
  to { transform: scale(1); }
`;

/** The header row of a table moves down with the scroll position of the page. */
const stickyTableHeader = keyframes`
  from { transform: translateY(0); }
  to { transform: translateY(var(--sticky-header-travel)); }
`;

/** The space above a table for its column controls, it overlaps the block above. */
const TABLE_CONTROLS_HEIGHT = 36;

/** The space kept above a heading when the page scrolls to it. */
const HEADING_SCROLL_OFFSET = 72;

/**
 * Matches the position anchor of a heading, which is the element before it. The
 * cursor of a collaborator may be between them.
 */
const anchorOf = (heading: string) =>
  `.${EditorStyleHelper.headingPositionAnchor}:has(+ ${heading}, + .${EditorStyleHelper.multiplayerCursor} + ${heading})`;

/**
 * Matches the position anchor of a heading that is the title of a toggle block.
 * Excludes toggle blocks inside of other containers, such as tables and notices.
 */
const toggleHeadingAnchor = `.${EditorStyleHelper.toggleBlockContent} > .${EditorStyleHelper.headingPositionAnchor}:first-child:not(.ProseMirror :not(.${EditorStyleHelper.toggleBlock}, .${EditorStyleHelper.toggleBlockContent}) *)`;

/** The frame of a file in the editor, which holds the progress bar of an upload. */
const uploadFrame = `.${EditorStyleHelper.imageWrapper}, .${EditorStyleHelper.videoWrapper}, .widget, .${EditorStyleHelper.pdfWrapper}`;

/** The content of a file in the editor, without its frame or hidden controls. */
const uploadContent = [
  `.${EditorStyleHelper.imageWrapper} > a`,
  `.${EditorStyleHelper.imageWrapper} > img`,
  `.${EditorStyleHelper.imageWrapper} > .${EditorStyleHelper.imageHandle}`,
  `.${EditorStyleHelper.videoWrapper} > video`,
  ".widget > *",
  `.${EditorStyleHelper.pdfWrapper} > :first-child`,
  `.${EditorStyleHelper.pdfWrapper} > embed`,
].join(", ");

export const pulse = (color: string) => keyframes`
  0% { box-shadow: 0 0 0 1px ${color} }
  50% { box-shadow: 0 0 0 4px ${color} }
  100% { box-shadow: 0 0 0 1px ${color} }
`;

const codeMarkCursor = () => css`
  /* Based on https://github.com/curvenote/editor/blob/main/packages/prosemirror-codemark/src/codemark.css */
  .no-cursor {
    caret-color: transparent;
  }

  div:focus .fake-cursor,
  span:focus .fake-cursor {
    margin-right: -1px;
    border-left-width: 1px;
    border-left-style: solid;
    animation: ProseMirror-cursor-blink 1.1s steps(2, start) infinite;
    position: relative;
    z-index: 1;
  }
`;

/**
 * Builds the colors and fonts of rendered diagrams from a theme.
 *
 * @param theme the theme to use.
 * @returns the CSS declarations for a diagram container.
 */
const diagramTheme = (theme: DefaultTheme) => css`
  background: ${theme.codeBackground};
  border: 1px solid ${theme.codeBorder};
  --pele-bg: ${theme.codeBackground};
  --pele-fg: ${theme.text};
  --pele-muted: ${theme.textSecondary};
  --pele-line: ${theme.textSecondary};
  --pele-surface: ${theme.background};
  --pele-surface-alt: ${theme.backgroundSecondary};
  --pele-border: ${theme.inputBorder};
  --pele-accent: ${theme.accent};
  --pele-critical: ${theme.danger};
  --pele-font: ${theme.fontFamily};
  --pele-font-mono: ${theme.fontFamilyMono};
`;

/**
 * Builds the colors of a notice block from its base and text colors. The tint
 * is not opaque, so colors for content in the notice are blended onto it.
 *
 * @param theme the current theme.
 * @param base the base color of the notice.
 * @param text the color of the notice text and icon.
 * @returns the css for the notice colors.
 */
const noticeColors = (theme: DefaultTheme, base: string, text: string) => {
  const opacity = theme.isDark ? 0.15 : 0.08;
  const background = mix(opacity, base, theme.background);
  const blend = (value: string) =>
    blendColors(value, background, theme.isDark ? "screen" : "multiply");
  const divider = blend(theme.divider);

  return css`
    background: ${transparentize(1 - opacity, base)};
    border: 1px solid ${transparentize(theme.isDark ? 0.6 : 0.7, base)};
    color: ${text};

    --notice-background: ${background};
    --notice-divider: ${divider};
    --notice-table-header: ${mix(0.25, divider, background)};
    --notice-code-background: ${blend(theme.codeBackground)};
    --notice-code-border: ${blend(theme.codeBorder)};
    --table-grip: ${divider};
    --table-grip-border: ${background};

    a,
    .${EditorStyleHelper.noticeIcon} {
      color: ${text};
    }
  `;
};

const mathStyle = (props: Props) => css`
  /* Based on https://github.com/benrbray/prosemirror-math/blob/master/style/math.css */

  .math-node {
    min-width: 1em;
    min-height: 1em;
    font-family: ${props.theme.fontFamilyMono};
    cursor: auto;
    white-space: pre-wrap;
    overflow-x: auto;
    overflow-y: hidden;
  }

  .math-node.empty-math .math-render::before {
    content: "Empty math";
    color: ${props.theme.placeholder};
    font-size: 14px;
  }

  .math-node .math-render.parse-error::before {
    content: "(math error)";
    color: ${props.theme.brand.red};
    cursor: help;
  }

  .math-node.ProseMirror-selectednode {
    outline: none;
  }

  .math-node .math-src {
    display: none;
    color: ${props.theme.codeStatement};
    tab-size: 4;

    .ProseMirror-focused {
      border-radius: 2px;
      outline: none;
    }
  }

  .math-node.ProseMirror-selectednode .math-src {
    display: inline;
  }

  .math-node.ProseMirror-selectednode .math-render {
    display: none;
  }

  math-inline {
    display: inline;
    white-space: nowrap;
  }

  math-inline .math-render {
    display: inline-block;
  }

  math-inline .math-src .ProseMirror {
    display: inline;
    margin: 0px 3px;
  }

  math-block {
    display: block;
  }

  math-block .math-render {
    display: block;
  }

  math-block.ProseMirror-selectednode,
  math-block.empty-math {
    border-radius: 4px;
    border: 1px solid ${props.theme.codeBorder};
    background: ${props.theme.codeBackground};
    padding: 0.75em 1em;
    font-family: ${props.theme.fontFamilyMono};
    font-size: 90%;
  }

  math-block.empty-math {
    text-align: center;
  }

  math-block .math-src .ProseMirror {
    width: 100%;
    display: block;
    outline: none;
  }

  math-block .katex-display {
    margin: 0;
  }

  .katex-html *::selection {
    background-color: none !important;
  }

  .math-node.math-select .math-render {
    background-color: #c0c0c0ff;
  }

  math-inline.math-select .math-render {
    padding-top: 2px;
  }
`;

const codeBlockStyle = (props: Props) => css`
  .token.comment,
  .token.prolog,
  .token.doctype,
  .token.cdata {
    color: ${props.theme.codeComment};
  }

  .token.punctuation {
    color: ${props.theme.codePunctuation};
  }

  .token.namespace {
    opacity: 0.7;
  }

  .token.boolean,
  .token.number {
    color: ${props.theme.codeNumber};
  }

  .token.property,
  .token.variable {
    color: ${props.theme.codeProperty};
  }

  .token.tag {
    color: ${props.theme.codeTag};
  }

  .token.char,
  .token.builtin,
  .token.string {
    color: ${props.theme.codeString};
  }

  .token.selector {
    color: ${props.theme.codeSelector};
  }

  .token.attr-name {
    color: ${props.theme.codeAttrName};
  }

  .token.attr-value,
  .token.attr-value .token.punctuation {
    color: ${props.theme.codeAttrValue};
  }

  .token.operator {
    color: ${props.theme.codeOperator};
  }

  .token.namespace {
    opacity: 0.8;
  }

  .token.entity,
  .token.url,
  .language-css .token.string,
  .style .token.string {
    color: ${props.theme.codeEntity};
  }

  .token.attr-value,
  .token.keyword,
  .token.control,
  .token.directive,
  .token.unit {
    color: ${props.theme.codeKeyword};
  }

  .token.function,
  .token.class-name-definition {
    color: ${props.theme.codeFunction};
  }

  .token.class-name {
    color: ${props.theme.codeClassName};
  }

  .token.statement,
  .token.regex,
  .token.atrule {
    color: ${props.theme.codeStatement};
  }

  .token.placeholder,
  .token.variable {
    color: ${props.theme.codePlaceholder};
  }

  .token.deleted {
    color: ${props.theme.textDiffDeleted};
    background-color: ${props.theme.textDiffDeletedBackground};
  }

  .token.inserted {
    color: ${props.theme.textDiffInserted};
    background-color: ${props.theme.textDiffInsertedBackground};
    text-decoration: none;
  }

  .token.italic {
    font-style: italic;
  }

  .token.important,
  .token.bold {
    font-weight: bold;
  }

  .token.constant {
    color: ${props.theme.codeConstant};
  }

  .token.parameter {
    color: ${props.theme.codeParameter};
  }

  .token.important {
    color: ${props.theme.codeImportant};
  }

  .token.entity {
    cursor: help;
  }
`;

const diffStyle = (props: Props) => css`
  .${EditorStyleHelper.diffNodeInsertion},
  .${EditorStyleHelper.diffInsertion}:not([class^="component-"]),
  .${EditorStyleHelper.diffInsertion} > * {
    color: ${props.theme.textDiffInserted};
    background-color: ${props.theme.textDiffInsertedBackground};
    text-decoration: none;

    &.${EditorStyleHelper.diffCurrentChange} {
      outline-color: ${lighten(0.2, props.theme.textDiffInserted)};
      background-color: ${lighten(0.2, props.theme.textDiffInsertedBackground)};
      animation: ${pulse(lighten(0.2, props.theme.textDiffInsertedBackground))}
        150ms 1;
    }
  }

  .${EditorStyleHelper.diffNodeInsertion} {
    &[class*="component-"] {
      outline: 4px solid ${props.theme.textDiffInsertedBackground};
    }

    td,
    th {
      border-color: ${props.theme.textDiffInsertedBackground};
    }
  }

  .${EditorStyleHelper.diffNodeInsertion}[class*="component-"],
  .${EditorStyleHelper.diffNodeInsertion}.math-node,
  ul.${EditorStyleHelper.diffNodeInsertion},
  li.${EditorStyleHelper.diffNodeInsertion} {
    border-radius: ${EditorStyleHelper.blockRadius};
  }

  td.${EditorStyleHelper.diffNodeInsertion},
  th.${EditorStyleHelper.diffNodeInsertion} {
    border-color: ${props.theme.textDiffInsertedBackground};
  }

  .${EditorStyleHelper.diffNodeDeletion},
  .${EditorStyleHelper.diffDeletion}:not([class^="component-"]),
  .${EditorStyleHelper.diffDeletion} > * {
    color: ${props.theme.textDiffDeleted};
    background-color: ${props.theme.textDiffDeletedBackground};
    text-decoration: line-through;

    &.${EditorStyleHelper.diffCurrentChange} {
      outline-color: ${lighten(0.2, props.theme.textDiffDeletedBackground)};
      background-color: ${lighten(0.2, props.theme.textDiffDeletedBackground)};
      animation: ${pulse(lighten(0.2, props.theme.textDiffDeletedBackground))}
        150ms 1;
    }
  }

  .${EditorStyleHelper.diffNodeDeletion} {
    &[class*="component-"] {
      outline: 4px solid ${props.theme.textDiffDeletedBackground};
    }

    .mention {
      background-color: ${props.theme.textDiffDeletedBackground};
    }

    td,
    th {
      border-color: ${props.theme.textDiffDeletedBackground};
    }
  }

  .${EditorStyleHelper.diffNodeDeletion}[class*="component-"],
  .${EditorStyleHelper.diffNodeDeletion}.math-node,
  ul.${EditorStyleHelper.diffNodeDeletion},
  li.${EditorStyleHelper.diffNodeDeletion} {
    border-radius: ${EditorStyleHelper.blockRadius};
  }

  td.${EditorStyleHelper.diffNodeDeletion},
  th.${EditorStyleHelper.diffNodeDeletion} {
    border-color: ${props.theme.textDiffDeletedBackground};
  }

  .${EditorStyleHelper.diffNodeModification},
  .${EditorStyleHelper.diffModification}:not([class^="component-"]),
  .${EditorStyleHelper.diffModification} > * {
    color: ${props.theme.text};
    background-color: ${transparentize(0.7, "#FFA500")};
    text-decoration: none;

    &.${EditorStyleHelper.diffCurrentChange} {
      outline-color: ${lighten(0.1, "#FFA500")};
      background-color: ${transparentize(0.5, "#FFA500")};
      animation: ${pulse(transparentize(0.5, "#FFA500"))} 150ms 1;
    }
  }

  .${EditorStyleHelper.diffNodeModification} {
    background-color: ${transparentize(0.7, "#FFA500")};

    &[class*="component-"] {
      outline: 4px solid ${transparentize(0.5, "#FFA500")};
    }

    td,
    th {
      border-color: ${transparentize(0.5, "#FFA500")};
    }
  }

  .${EditorStyleHelper.diffNodeModification}[class*="component-"],
  .${EditorStyleHelper.diffNodeModification}.math-node,
  ul.${EditorStyleHelper.diffNodeModification},
  li.${EditorStyleHelper.diffNodeModification} {
    border-radius: ${EditorStyleHelper.blockRadius};
  }

  td.${EditorStyleHelper.diffNodeModification},
  th.${EditorStyleHelper.diffNodeModification} {
    border-color: ${transparentize(0.5, "#FFA500")};
  }
`;

const findAndReplaceStyle = (props: Props) => css`
  & ::highlight(search-results) {
    background-color: rgba(255, 213, 0, 0.25);
  }

  & ::highlight(search-results-current) {
    background-color: rgba(255, 213, 0, 0.75);
    color: ${props.theme.textHighlightForeground};
  }

  .find-result:not(:has(.mention)),
  .find-result .mention {
    background: rgba(255, 213, 0, 0.25);
  }

  .find-result.current-result:not(:has(.mention)),
  .find-result.current-result .mention {
    background: rgba(255, 213, 0, 0.75);
    animation: ${pulse("rgba(255, 213, 0, 0.75)")} 150ms 1;
    color: ${props.theme.textHighlightForeground};
  }
`;

const emailStyle = (props: Props) => css`
  .attachment {
    display: block;
    color: ${props.theme.text} !important;
    box-shadow: 0 0 0 1px ${props.theme.divider};
    white-space: nowrap;
    border-radius: 8px;
    padding: 6px 8px;
  }
  .image:not(.image-icon) > img {
    width: auto;
    height: auto;
  }
`;

/**
 * Adjustments to line-height and paragraph margins for complex scripts. If adding
 * scripts here you also need to update the `getLangFor` method.
 *
 * @returns The CSS styles for complex scripts.
 */
const textStyle = () => css`
  /* Southeast Asian scripts */
  &:lang(th),  /* Thai */
    &:lang(lo),  /* Lao */
    &:lang(km),  /* Khmer */
    &:lang(my) {
    /* Burmese */
    p {
      line-height: 1.7;
    }

    .ProseMirror > p {
      margin-top: 0.8em;
      margin-bottom: 0.8em;
    }
  }

  /* South Asian scripts */
  &:lang(hi),  /* Hindi */
    &:lang(mr),  /* Marathi */
    &:lang(ne),  /* Nepali */
    &:lang(bn),  /* Bengali */
    &:lang(gu),  /* Gujarati */
    &:lang(pa),  /* Punjabi */
    &:lang(te),  /* Telugu */
    &:lang(ta),  /* Tamil */
    &:lang(ml),  /* Malayalam */
    &:lang(si) {
    /* Sinhala */
    p {
      line-height: 1.7;
    }

    .ProseMirror > p {
      margin-top: 0.8em;
      margin-bottom: 0.8em;
    }
  }

  /* Tibetan and related scripts */
  &:lang(bo) {
    p {
      line-height: 1.8;
    }

    .ProseMirror > p {
      margin-top: 0.8em;
      margin-bottom: 0.8em;
    }
  }

  /* Middle Eastern scripts */
  &:lang(ar),  /* Arabic */
    &:lang(fa),  /* Persian */
    &:lang(ur),  /* Urdu */
    &:lang(he) {
    /* Hebrew */
    p {
      line-height: 1.6;
    }
  }

  /* Ethiopic and other complex scripts */
  &:lang(am),  /* Amharic */
    &:lang(mn) {
    /* Mongolian */
    p {
      line-height: 1.7;
    }

    .ProseMirror > p {
      margin-top: 0.8em;
      margin-bottom: 0.8em;
    }
  }

  /* East Asian scripts */
  &:lang(zh),  /* Chinese */
    &:lang(ja),  /* Japanese */
    &:lang(ko) {
    /* Korean */
    p {
      line-height: 1.8;
    }

    .ProseMirror > p {
      margin-top: 0.8em;
      margin-bottom: 0.8em;
    }
  }
`;

const noticeStyle = () => css`
  .${EditorStyleHelper.notice} {
    hr:not(.ProseMirror-selectednode)::before {
      border-top-color: var(--notice-divider);
    }

    code,
    pre {
      background: var(--notice-code-background);
      border-color: var(--notice-code-border);
    }

    pre code {
      background: none;
    }

    .${EditorStyleHelper.codeBlock}.with-line-numbers
    .${EditorStyleHelper.codeBlockLineNumber} {
      background: var(--notice-code-background);
    }

    .${EditorStyleHelper.codeBlock}.collapsed::before {
      background: linear-gradient(
        to bottom,
        transparent 0%,
        var(--notice-code-background) 70%,
        var(--notice-code-background) 100%
      );
    }

    @media not print {
      .${EditorStyleHelper.mermaidDiagram} {
        background: var(--notice-code-background);
        border-color: var(--notice-code-border);
        --pele-bg: var(--notice-code-background);
      }
    }

    /* above the scroll shadow of a table that follows it */
    .${EditorStyleHelper.noticeIcon} {
      position: relative;
      z-index: 21;
    }

    /* the scroll area fills the notice padding and icon gutter, which leaves
       room for the row controls */
    .${EditorStyleHelper.tableScrollable} {
      margin-left: -36px;
      margin-right: -10px;
      padding-left: 36px;
      padding-right: 10px;
    }

    /* keep the click area inside the scroll area so that it does not scroll */
    .${EditorStyleHelper.tableAddColumn}:not(.first)::before {
      right: -10px;
    }

    .${EditorStyleHelper.tableShadowLeft}::before {
      left: -36px;
      border-left: 36px solid var(--notice-background);
    }

    .${EditorStyleHelper.tableShadowRight}::after {
      right: -10px;
      border-right: 10px solid var(--notice-background);
    }

    &:dir(rtl) {
      .${EditorStyleHelper.tableScrollable} {
        margin-left: -8px;
        margin-right: -38px;
        padding-left: 8px;
        padding-right: 38px;
      }

      .${EditorStyleHelper.tableShadowLeft}::before {
        left: -8px;
        border-left-width: 8px;
      }

      .${EditorStyleHelper.tableShadowRight}::after {
        right: -38px;
        border-right-width: 38px;
      }
    }

    .${EditorStyleHelper.tableFullWidth} {
      transform: none;

      .${EditorStyleHelper.tableScrollable} {
        width: auto;
      }

      table {
        width: 100%;
      }

      &.${EditorStyleHelper.tableShadowRight}::after {
        left: auto;
      }
    }

    table,
    tr,
    td,
    th {
      border-color: var(--notice-divider);
    }

    th {
      background: var(--notice-table-header);
    }

    .${EditorStyleHelper.tableStickyHeader} > .${EditorStyleHelper.tableScrollable} > table > tbody > tr:first-child > th {
      box-shadow:
        0 -1px 0 var(--notice-divider),
        0 1px 0 var(--notice-divider);
    }

    td[data-bgcolor],
    th[data-bgcolor] {
      background:
        linear-gradient(var(--cell-bg-color), var(--cell-bg-color)),
        linear-gradient(var(--notice-background), var(--notice-background));
    }
  }
`;

const style = (props: Props) => css`
--font-size-p: var(--font-size-body);
--font-size-h1: 28px;
--font-size-h2: 22px;
--font-size-h3: 18px;
--font-size-h4: 16px;
--font-size-h5: 15px;
--font-size-h6: 15px;

flex-grow: ${props.grow ? 1 : 0};
justify-content: start;
color: ${props.theme.text};
font-family: ${props.theme.fontFamily};
font-weight: ${props.theme.fontWeightRegular};
font-size: 1em;
line-height: -0.011;
width: 100%;

.mention {
  background: ${props.theme.mentionBackground};
  color: ${props.theme.text};
  border-radius: 8px;
  padding-top: 1px;
  padding-bottom: 1px;
  padding-left: 4px;
  padding-right: 6px;
  font-weight: 500;
  font-size: 0.9em;
  cursor: default;
  text-decoration: none !important;

  display: inline-flex;
  align-items: center;
  gap: 4px;
  vertical-align: bottom;

  /* Keep icons at their intended size when the mention wraps. */
  &::before,
  svg,
  img {
    flex-shrink: 0;
  }

  /* External resource titles stay on one line, while internal mentions can
     wrap to fit constrained containers such as table cells. */
  &[data-type="issue"],
  &[data-type="pull_request"],
  &[data-type="project"],
  &[data-type="url"]:not([data-display="card"]) {
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;

    span {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      /* Text sets white-space: normal, so nowrap cannot simply be inherited. */
      white-space: nowrap;
    }

    /* Only the label truncates; trailing identifiers stay whole. */
    span ~ span {
      flex-shrink: 0;
    }
  }

  &:${hover},
  &[${EditorStyleHelper.mentionMenuTarget}] {
    cursor: default;
    background: ${props.theme.mentionHoverBackground};
  }

  /* Date mentions only open the picker when editable, so no hover affordance
     in read-only mode. */
  ${
    props.readOnly
      ? `&[data-type="date"]:${hover} {
    background: ${props.theme.mentionBackground};
  }`
      : ""
  }

  &[data-type="user"],
  &[data-type="group"] {
    gap: 0;
  }

  /* Date mentions are plain text, so they inherit the surrounding font weight
     (e.g. bold when placed inside a heading). */
  &[data-type="date"] {
    font-weight: inherit;
  }

  &.mention-user::before {
    content: "@";
  }

  &.mention-document::before {
    content: "+";
  }

  &[data-display="card"] {
    display: flex;
    align-items: stretch;
    gap: 0;
    box-sizing: border-box;
    width: 100%;
    min-height: 88px;
    margin: 4px 0;
    padding: 0;
    overflow: hidden;
    white-space: normal;
    font-size: 15px;
    line-height: 1.4;
    border-radius: 8px;
    border: 1px solid ${props.theme.divider};
    background: ${props.theme.background};
    cursor: pointer;
    vertical-align: top;

    &:${hover},
    &[${EditorStyleHelper.mentionMenuTarget}] {
      background: ${props.theme.backgroundSecondary};
    }

    &.ProseMirror-selectednode {
      outline: 2px solid ${props.theme.selected};
      outline-offset: -1px;
    }
  }
}

.component-mention:has([data-display="card"]) {
  display: block;
}

// Cards are inline nodes displayed as blocks, so hide the forced line below
.component-mention:has([data-display="card"]) + img.ProseMirror-separator,
.component-mention:has([data-display="card"])
  + img.ProseMirror-separator
  + br.ProseMirror-trailingBreak {
  display: none;
}

// Keep the cursor hack before cards but out of the flow, so it does not add a line above
img.ProseMirror-separator:has(+ .component-mention [data-display="card"]) {
  position: absolute;
}

.${EditorStyleHelper.suggestionTrigger} {
  background: ${props.theme.mentionBackground};
  border-radius: 4px;
  box-shadow: 0 0 0 2px ${props.theme.mentionBackground};
  box-decoration-break: clone;
}

> div {
  background: transparent;
}

& * {
  box-sizing: content-box;
}

& > .ProseMirror {
  position: relative;
  outline: none;
  word-wrap: break-word;
  white-space: pre-wrap;
  white-space: break-spaces;
  padding: ${props.editorStyle?.padding ?? "initial"};
  margin: ${props.editorStyle?.margin ?? "initial"};

  & > .${EditorStyleHelper.multiplayerCursor} {
    display: none;
  }

  & > * {
    margin-top: .5em;
    margin-bottom: .5em;

    &:last-child {
      margin-bottom: 0;
    }
  }

  & > :first-child,
  & > button:first-child + * {
    margin-top: 0 !important;
  }

  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    margin-top: 1em;
    margin-bottom: 0.25em;
    line-height: inherit;
    font-weight: 600;
    cursor: text;
    clear: both;

    & + p,
    // accounts for block insert trigger and other widgets between heading and paragraph
    & + .ProseMirror-widget + p {
      margin-top: 0.25em;
    }

    &:not(.placeholder):not([data-heading-prefix]) {
      &::before {
        display: none;
        font-family: ${props.theme.fontFamilyMono};
        color: ${props.theme.textSecondary};
        font-size: 13px;
        font-weight: 500;
        line-height: 0;
        margin-left: -24px;
        opacity: 0;
        width: 24px;
      }

      &:dir(rtl)::before {
        margin-left: 0;
        margin-right: -24px;
      }
    }
  }

  // all of heading sizes are stepped down one from global styles, except h1
  // which is between h1 and h2
  h1 { font-size: var(--font-size-h1); }
  h2 { font-size: var(--font-size-h2); }
  h3 { font-size: var(--font-size-h3); }
  h4 { font-size: var(--font-size-h4); }
  h5 { font-size: var(--font-size-h5); }
  h6 { font-size: var(--font-size-h6); }

  [data-heading-prefix]::before {
    content: attr(data-heading-prefix);
    color: ${props.theme.text};
    margin-inline-end: 0.25em;
  }

  .${EditorStyleHelper.multiplayerSelection} {
    transition: background-color 500ms ease-in-out;
  }

  .${EditorStyleHelper.multiplayerCursor} {
    position: relative;
    margin-left: -1px;
    margin-right: -1px;
    border-left: 1px solid black;
    border-right: 1px solid black;
    height: 1em;
    word-break: normal;
    user-select: none;

    &::after {
      content: "";
      display: block;
      position: absolute;
      left: -8px;
      right: -8px;
      top: 0;
      bottom: 0;
    }
    > div {
      opacity: 0;
      transition: opacity 100ms ease-in-out;
      position: absolute;
      top: -1.8em;
      font-size: 13px;
      background-color: rgb(250, 129, 0);
      font-style: normal;
      line-height: normal;
      user-select: none;
      white-space: nowrap;
      color: white;
      padding: 2px 6px;
      font-weight: 500;
      border-radius: 4px;
      pointer-events: none;
      left: -1px;
    }

    &:hover {
      > div {
        opacity: 1;
      }
    }
  }
}

&.show-cursor-names .${EditorStyleHelper.multiplayerCursor} > div {
  opacity: 1;
}

pre {
  white-space: pre-wrap;
}

li {
  position: relative;
}

iframe.embed {
  width: 100%;
  height: 400px;
  border: 1px solid ${props.theme.embedBorder};
  border-radius: ${EditorStyleHelper.blockRadius};
}

.image,
.video {
  line-height: 0;
  text-align: center;
  max-width: 100%;
  clear: both;
  position: relative;
  z-index: 1;

  img,
  video {
    pointer-events: ${props.readOnly ? "initial" : "none"};
    display: inline-block;
    max-width: 100%;
  }

  video {
    pointer-events: initial;
    ${videoStyle}
  }

  .ProseMirror-selectednode img {
    pointer-events: initial;
  }
}

.image .${EditorStyleHelper.imageWrapper},
.image .${EditorStyleHelper.imageWrapper} img {
  width: var(--image-width, auto);
}

.image .${EditorStyleHelper.imageWrapper},
.image .${EditorStyleHelper.imageWrapper} img {
  border-radius: ${EditorStyleHelper.mediaRadius};
}

.image .${EditorStyleHelper.imageWrapper}.ProseMirror-selectednode,
.image .${EditorStyleHelper.imageWrapper}.ProseMirror-selectednode img {
  border-radius: ${EditorStyleHelper.mediaSelectedRadius};
}

/* Inside auto-layout table cells the plain pixel width would expand the cell  */
td .image .${EditorStyleHelper.imageWrapper},
th .image .${EditorStyleHelper.imageWrapper},
td .image .${EditorStyleHelper.imageWrapper} img,
th .image .${EditorStyleHelper.imageWrapper} img {
  width: min(var(--image-width), 100%);
}

.${EditorStyleHelper.uploadPlaceholder} {
  pointer-events: none;
  user-select: none;

  /* The content of the file is faded but not its frame, so that the progress bar on the frame is not faded */
  ${uploadContent} {
    opacity: 0.5;
  }

  /* Progress of the upload along the bottom of the file, after a delay so that quick uploads do not show it */
  ${uploadFrame} {
    position: relative;

    &::after {
      content: "";
      position: absolute;
      left: 0;
      bottom: 0;
      z-index: 1;
      height: 3px;
      width: calc(var(--upload-progress, 0) * 100%);
      background: ${props.theme.accent};
      opacity: 0;
      transition: width 200ms ease-out;
      animation: ${fadeIn} 200ms ease-in-out 2s forwards;
    }
  }
}

.${EditorStyleHelper.uploadEnter} {
  animation: ${uploadScaleIn} 150ms ease-out;
}

.${EditorStyleHelper.uploadComplete} {
  ${uploadContent} {
    /* Starts halfway through, from the opacity of the placeholder */
    animation: ${fadeIn} 500ms linear -250ms;
  }
}

.${EditorStyleHelper.uploadStatus} {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.${EditorStyleHelper.uploadReplaced} {
  display: none !important;
}

.image-icon {
  display: inline-block;
  text-align: initial;
  clear: initial;
  vertical-align: text-bottom;

  .${EditorStyleHelper.imageWrapper} {
    margin: 0;
  }
}

.image-right-50 {
  float: right;
  margin-left: 2em;
  margin-bottom: 1em;
  clear: initial;
}

.image-left-50 {
  float: left;
  margin-right: 2em;
  margin-bottom: 1em;
  clear: initial;
}

// Text beside a floated image on a narrow screen wraps too much, so stack it
@media (max-width: ${breakpoints.tablet - 1}px) {
  .image-left-50,
  .image-right-50 {
    float: none;
    margin: 0 0 1em;
    clear: both;
  }
}

.image-full-width {
  width: initial;
  max-width: 100vw;
  clear: both;
  position: initial;
  transform: translateX(calc(50% + var(--container-width) * -0.5 + var(--full-width-transform-offset, 0px)));

  img {
    max-width: 100vw;
    max-height: min(450px, 50vh);
    object-fit: cover;
    object-position: center;
  }
}

.${EditorStyleHelper.tableFullWidth} {
  transform: translateX(calc(50% + ${
    EditorStyleHelper.padding
  }px + var(--container-width) * -0.5 + var(--full-width-transform-offset, 0px)));

  .${EditorStyleHelper.tableScrollable},
  table {
    width: calc(var(--container-width) - ${EditorStyleHelper.padding * 2}px);
  }

  &.${EditorStyleHelper.tableShadowRight}::after {
    left: calc(var(--container-width) - ${EditorStyleHelper.padding * 3}px);
  }
}

.column-resize-handle {
  ${props.readOnly ? "display: none;" : ""}
  position: absolute;
  right: -1px;
  top: 0;
  bottom: -1px;
  width: 2px;
  z-index: 20;
  background-color: ${props.theme.text};
  pointer-events: none;
}

.resize-cursor {
  ${props.readOnly ? "pointer-events: none;" : ""}
  cursor: ew-resize;
  cursor: col-resize;
}

/* Nested editable content, such as math source and image captions, keeps its
   own caret and selection while focused. */
.ProseMirror-hideselection:not(:has([contenteditable="true"]:focus)) *::selection {
  background: transparent;
}
.ProseMirror-hideselection:not(:has([contenteditable="true"]:focus)) *::-moz-selection {
  background: transparent;
}
.ProseMirror-hideselection:not(:has([contenteditable="true"]:focus)) {
  caret-color: transparent;
}

/* Text blocks selected with the drag handle do not get an outline. Chained
   :not() as the email CSS inliner does not support selector lists in :not(). */
.ProseMirror-selectednode:not(p):not(h1):not(h2):not(h3):not(h4):not(h5):not(h6):not(ul):not(ol):not(li):not(blockquote):not(hr) {
  outline: 2px solid ${props.readOnly ? "transparent" : props.theme.selected};

  @media print {
    outline: none;
  }
}

.ProseMirror.dragging .ProseMirror-selectednode,
.ProseMirror .${EditorStyleHelper.draggingSource} {
  opacity: 0.25;
}

.ProseMirror.dragging *::selection {
  background: transparent;
}
.ProseMirror.dragging *::-moz-selection {
  background: transparent;
}
.ProseMirror.dragging .selectedCell::after {
  display: none;
}

img.ProseMirror-separator {
  display: inline;
  border: none !important;
  margin: 0 !important;
}

.component-image {
  display: block;
}

.component-image:has(.image-icon) {
  display: inline-block;
  vertical-align: text-bottom;
}

.image-commented .${EditorStyleHelper.imageWrapper} {
  outline: ${props.theme.commentedImageOutlineLight} solid 2px;
}

// Removes forced paragraph spaces below images, this is needed to images
// being inline nodes that are displayed like blocks
.component-image + img.ProseMirror-separator,
.component-image + img.ProseMirror-separator + br.ProseMirror-trailingBreak {
  display: none;
}

// Keep the cursor hack before images but out of the flow, so it does not add a line above
img.ProseMirror-separator:has(+ .component-image) {
  position: absolute;
}

// Let paragraphs of floated images collapse so consecutive floats line up
p:has(> .component-image > .image-left-50, > .component-image > .image-right-50) {
  min-height: 0;
}

// In static HTML the parser lifts floats out of their paragraph, leaving empty ones
p:empty:has(+ .image-left-50, + .image-right-50),
&:is(.image-left-50, .image-right-50) + br.ProseMirror-trailingBreak + p:empty {
  min-height: 0;
}

&:is(.image-left-50, .image-right-50) + br.ProseMirror-trailingBreak {
  display: none;
}

.${EditorStyleHelper.imageCaption} {
  border: 0;
  display: block;
  font-style: italic;
  font-weight: normal;
  font-size: 13px;
  color: ${props.theme.textSecondary};
  padding: 8px 0 4px;
  line-height: 16px;
  text-align: center;
  min-height: 1em;
  outline: none;
  background: none;
  resize: none;
  user-select: text;
  margin: 0 auto !important;
  width: 100%;
  max-width: 100vw;
}

.ProseMirror[contenteditable="false"] {
  .${EditorStyleHelper.imageCaption} {
    pointer-events: none;
  }
  .${EditorStyleHelper.imageCaption}:empty {
    visibility: hidden;
  }
}

.${EditorStyleHelper.headingPositionAnchor}, .${EditorStyleHelper.imagePositionAnchor} {
  color: ${props.theme.text};
  pointer-events: none;
  display: block;
  position: relative;
  top: -60px;
  visibility: hidden;
}

.${EditorStyleHelper.headingPositionAnchor} {
  top: -${HEADING_SCROLL_OFFSET}px;
}

.${EditorStyleHelper.headingPositionAnchor}:first-child,
// Edge case where multiplayer cursor is between start of cell and heading
.${EditorStyleHelper.headingPositionAnchor}:first-child + .${EditorStyleHelper.multiplayerCursor},
// Edge case where table grips are between start of cell and heading
.${EditorStyleHelper.headingPositionAnchor}:first-child + [role=button] + [role=button] {
  & + h1,
  & + h2,
  & + h3,
  & + h4,
  & + h5,
  & + h6 {
    margin-top: 0;
  }
}

a:first-child {
  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    margin-top: 0;
  }
}

h1:not(.placeholder):not([data-heading-prefix])::before {
  content: "H1";
}
h2:not(.placeholder):not([data-heading-prefix])::before {
  content: "H2";
}
h3:not(.placeholder):not([data-heading-prefix])::before {
  content: "H3";
}
h4:not(.placeholder):not([data-heading-prefix])::before {
  content: "H4";
}
h5:not(.placeholder):not([data-heading-prefix])::before {
  content: "H5";
}
h6:not(.placeholder):not([data-heading-prefix])::before {
  content: "H6";
}

.ProseMirror[contenteditable="true"]:focus-within,
.ProseMirror-focused {
  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    &:not(.placeholder):not([data-heading-prefix])::before {
      opacity: 1;
    }
    &:hover:not(.placeholder):not([data-heading-prefix])::before,
    &.${EditorStyleHelper.dragHandleTarget}:not(.placeholder):not([data-heading-prefix])::before {
      opacity: 0;
    }
    &[data-heading-prefix]::before {
      opacity: ${props.readOnly ? 1 : 0.75};
    }
  }
}

.ProseMirror[contenteditable="true"] {
  & .${EditorStyleHelper.imageWrapper}.ProseMirror-selectednode > a {
    /* force zoom-in cursor if image node is selected */
    cursor: zoom-in !important;
  }
  &.ProseMirror-focused {
    .${EditorStyleHelper.imageWrapper}:not(.ProseMirror-selectednode) > a {
      /* prevents cursor from turning to pointer on pointer down */
      pointer-events: none;
    }
  }
  &:not(.ProseMirror-focused) {
    .${EditorStyleHelper.imageWrapper}  {
      & > a[href] {
        cursor: pointer;
      }
      & > a:not([href]) {
        /* prevents cursor from turning to pointer on pointer down */
        pointer-events: none;
      }
    }
  }
}

.ProseMirror[contenteditable="false"] {
  .${EditorStyleHelper.imageWrapper}  {
    & > a[href] {
      cursor: pointer;
    }
    & > a:not([href]) {
      cursor: zoom-in;
    }
  }
}

.with-emoji {
  margin-${props.$rtl ? "right" : "left"}: -1em;
}

.emoji img {
  width: 1em;
  height: 1em;
  vertical-align: middle;
  position: relative;
  top: -0.1em;
}

.${EditorStyleHelper.headingCopyLink} {
  display: none;
  visibility: visible;
  pointer-events: auto;
  position: absolute;
  left: 0;
  top: ${HEADING_SCROLL_OFFSET}px;
  height: 1lh;

  /* Sit left of the block drag handle, or in its place when read-only. */
  margin-left: ${props.readOnly ? -26 : -38}px;
  width: ${props.readOnly ? 26 : 18}px;
  align-items: center;
  justify-content: center;
  opacity: 0;
  user-select: none;
  color: ${props.theme.textTertiary};
  transition: color 150ms ease-in-out;
  cursor: var(--pointer);
  background: none;
  outline: none;
  border: 0;
  padding: 0;
  font-weight: 500;
  font-family: ${props.theme.fontFamilyMono};
  font-size: inherit;
  line-height: inherit;
  box-sizing: border-box;

  &::before {
    content: "#";
    font-size: 16px;
    line-height: 1;
  }

  &:hover {
    opacity: 1;
    color: ${props.theme.text};
  }
}

/* Match the font size and top margin of the heading. The anchor has no height,
   so their margins collapse and the copy button aligns with the first line. */
.ProseMirror > .${EditorStyleHelper.headingPositionAnchor} {
  margin-top: 1em;
  clear: both;

  > .${EditorStyleHelper.headingCopyLink} {
    display: inline-flex;
  }
}

${[1, 2, 3, 4, 5, 6]
  .map(
    (level) =>
      `.ProseMirror > ${anchorOf(`h${level}`)},
       ${toggleHeadingAnchor}:has(~ .${EditorStyleHelper.toggleBlockHead} > h${level}) { font-size: var(--font-size-h${level}); }`
  )
  .join("\n")}

${anchorOf(`.heading-content:is(:hover, .${EditorStyleHelper.dragHandleTarget})`)} > .${EditorStyleHelper.headingCopyLink} {
  opacity: 1;
}

${anchorOf(".heading-content:dir(rtl)")} > .${EditorStyleHelper.headingCopyLink} {
  left: auto;
  right: 0;
  margin-left: 0;
  margin-right: ${props.readOnly ? -26 : -38}px;
}

/* Sit beside the fold control, which follows the direction of the toggle block
   rather than the heading. The padding keeps the button hovered up to it, and the
   fade keeps it visible while the pointer crosses the drag handle. */
${toggleHeadingAnchor} > .${EditorStyleHelper.headingCopyLink} {
  display: inline-flex;
  inset-inline: 0 auto;
  margin-inline: ${props.readOnly ? -46 : -58}px 0;
  width: ${props.readOnly ? 26 : 38}px;
  padding-inline-end: ${props.readOnly ? 0 : 20}px;
  transition: color 150ms ease-in-out, opacity 150ms ease-in-out;
}

.${EditorStyleHelper.headingPositionAnchor}:has(~ .${EditorStyleHelper.toggleBlockHead}:hover) > .${EditorStyleHelper.headingCopyLink},
.${EditorStyleHelper.toggleBlockButton}:hover + .${EditorStyleHelper.toggleBlockContent} > .${EditorStyleHelper.headingPositionAnchor} > .${EditorStyleHelper.headingCopyLink} {
  opacity: 1;
}

.ProseMirror > {
  h1,
  h2,
  h3,
  h4,
  h5,
  h6 {
    &:not(.placeholder):not([data-heading-prefix])::before {
      display: ${props.readOnly ? "none" : "inline-block"};
    }
  }
}

.placeholder::before {
  display: block;
  opacity: 0;
  transition: opacity 150ms ease-in-out;
  content: ${props.readOnly ? "" : "attr(data-empty-text)"};
  pointer-events: none;
  height: 0;
  color: ${props.theme.placeholder};
}

/** Show the placeholder if focused or the first visible item nth(2) accounts for block insert trigger */
.ProseMirror-focused .placeholder::before,
.placeholder:nth-child(1)::before,
.placeholder:nth-child(2)::before {
  opacity: 1;
}

/** An empty paragraph that holds an uploading image is not empty to the user */
.placeholder:has(> .${EditorStyleHelper.uploadPlaceholder})::before {
  content: none;
}

${
  props.commenting
    ? `
.${EditorStyleHelper.comment} {
  &:not([data-resolved]):not([data-draft]), &[data-draft][data-user-id="${
    props.userId ?? ""
  }"]  {
    text-decoration: underline 2px ${props.theme.commentMarkBackground};
    transition: background 100ms ease-in-out;

    &:hover {
      ${props.readOnly ? "cursor: var(--pointer);" : ""}
      background: ${props.theme.commentMarkBackground};

      * {
        background: transparent !important;
      }
    }
  }
}
`
    : `
.${EditorStyleHelper.comment} {
  background: transparent !important;
  border: none !important;
}
`
}

.${EditorStyleHelper.notice} {
  display: flex;
  align-items: center;
  position: relative;
  ${noticeColors(props.theme, props.theme.noticeInfoBackground, props.theme.noticeInfoText)}
  border-radius: ${EditorStyleHelper.blockRadius};
  padding: 8px 10px 8px 8px;
  margin: .5em 0;

  a {
    text-decoration: underline;
  }

  p:first-child {
    margin-top: 0;
  }

  p:last-child {
    margin-bottom: 0;
  }
}

.${EditorStyleHelper.notice} .${EditorStyleHelper.noticeContent} {
  flex-grow: 1;
  min-width: 0;
}

.${EditorStyleHelper.notice} {
  .${EditorStyleHelper.noticeIcon} {
    width: 24px;
    height: 24px;
    align-self: flex-start;
    margin-right: 4px;
  }

  &:dir(rtl) .${EditorStyleHelper.noticeIcon} {
    margin-right: 0;
    margin-left: 4px;
  }
}

.${EditorStyleHelper.notice}.tip {
  ${noticeColors(props.theme, props.theme.noticeTipBackground, props.theme.noticeTipText)}
}

.${EditorStyleHelper.notice}.warning {
  ${noticeColors(props.theme, props.theme.noticeWarningBackground, props.theme.noticeWarningText)}
}

.${EditorStyleHelper.notice}.success {
  ${noticeColors(props.theme, props.theme.noticeSuccessBackground, props.theme.noticeSuccessText)}
}

blockquote {
  margin: 0;
  padding: 8px 10px 8px 1.5em;
  overflow: hidden;
  position: relative;

  &::before {
    content: "";
    display: inline-block;
    width: 2px;
    border-radius: 1px;
    position: absolute;
    margin-left: -1.5em;
    top: 0;
    bottom: 0;
    background: ${props.theme.quote};
  }

  &:dir(rtl)::before {
    margin-left: 0;
    margin-right: -1.5em;
  }
}

b,
strong {
  font-weight: 600;
}

.template-placeholder {
  color: ${props.theme.placeholder};
  border-bottom: 1px dotted ${props.theme.placeholder};
  border-radius: 2px;
  cursor: text;

  &:hover {
    border-bottom: 1px dotted
      ${props.readOnly ? props.theme.placeholder : props.theme.textSecondary};
  }
}

p {
  margin: 0;
  min-height: 1.6em;
}

/* Make top-level paragraphs a positioning context so the comment gutter anchors
   to them (flush with the content column) */
.ProseMirror > p {
  position: relative;
}

.heading-content {
  position: relative;
}

/* The heading is taller than the line, so pin the gutter vertically to center
   its indicators against the text. Horizontal alignment is handled by the
   gutter's own rule. */
.heading-content .${EditorStyleHelper.commentGutter} {
  top: 0;
  bottom: 0;
  justify-content: center;
}

.heading-content a,
p a {
  color: ${props.theme.text};
  text-decoration: underline;
  text-decoration-color: ${lighten(0.5, props.theme.text)};
  text-decoration-thickness: 1px;
  text-underline-offset: .15em;
  font-weight: 500;

  &:hover {
    text-decoration: underline;
    text-decoration-color: ${props.theme.text};
    text-decoration-thickness: 1px;
  }
}

.heading-content a {
  font-weight: inherit;
}

a {
  color: ${props.theme.link};
  cursor: pointer;
}

.ProseMirror-focused {
  a {
    cursor: text;
  }
}

a:hover {
  text-decoration: ${props.readOnly ? "underline" : "none"};
}

ul,
ol {
  margin: 0 0.1em 0 ${props.staticHTML ? "0" : "-26px"};
  padding: 0 0 0 48px;

  &:has(p:dir(rtl)) {
    direction: rtl;
  }

  &:has(p:dir(rtl)),
  &:dir(rtl) {
    margin: 0 ${props.staticHTML ? "0" : "-26px"} 0 0.1em;
    padding: 0 48px 0 0;
  }
}

ol ol {
  list-style: lower-alpha;
}

ol ol ol {
  list-style: lower-roman;
}

ul li,
ol li {
  position: relative;
  white-space: initial;
  text-align: start;
  margin-top: .25em;

  p {
    white-space: pre-wrap;
  }

  > div {
    width: 100%;
  }
}

.${EditorStyleHelper.checklistWrapper} {
  position: relative;
  margin: 1em 0;
}

li .${EditorStyleHelper.checklistWrapper} {
  position: static;
  margin: 0;
}

.${EditorStyleHelper.checklistCompletedToggle} {
  position: absolute;
  top: -8px;
  right: 0;
  padding: 4px 8px;
  font-size: 12px;
  background: ${props.theme.background};
  border: 1px solid ${props.theme.buttonNeutralBorder};
  border-radius: 6px;
  color: ${props.theme.textSecondary};
  cursor: var(--pointer);
  user-select: none;
  z-index: 1;
  opacity: 0;
  transition: all 100ms ease-in-out;

  &:${hover} {
    background: ${props.theme.buttonNeutralBackground};
    color: ${props.theme.text};
  }

  &:active {
    transform: scale(0.98);
  }
}

.${EditorStyleHelper.checklistWrapper}:${hover} .${EditorStyleHelper.checklistCompletedToggle},
.${EditorStyleHelper.checklistWrapper}:focus-within .${EditorStyleHelper.checklistCompletedToggle} {
  opacity: 1;
}

.${EditorStyleHelper.checklistWrapper}.${EditorStyleHelper.checklistCompletedHidden} .${EditorStyleHelper.checklistCompletedToggle} {
  opacity: 1;
}

td .${EditorStyleHelper.checklistCompletedToggle},
th .${EditorStyleHelper.checklistCompletedToggle} {
  top: -32px;
}

.${EditorStyleHelper.checklistWrapper}.${EditorStyleHelper.checklistCompletedHidden} ul.checkbox_list > li.checked {
  display: none;
}

ul.checkbox_list {
  padding: 0;
  margin-left: -24px;
  margin-right: 0;

  & > li {
    display: flex;
    list-style: none;
    padding-left: 24px;
    padding-right: 0;
  }

  &:has(p:dir(rtl)) {
    margin-left: 0;
    margin-right: -24px;

    & > li {
      padding-left: 0;
      padding-right: 24px;
    }
  }
}

ul.checkbox_list > li.checked > div > p {
  color: ${props.theme.textTertiary};
}

ul.checkbox_list {
  & > li > span[contenteditable="false"] {
    cursor: text;
  }

  .checkbox {
    display: inline-block;
    cursor: var(--pointer);
    pointer-events: ${
      props.readOnly && !props.readOnlyWriteCheckboxes ? "none" : "initial"
    };
    width: 14px;
    height: 14px;
    position: relative;
    top: 1px;
    transition: transform 100ms ease-in-out;
    opacity: .8;
    margin: 0 0.5em 0 0;

    &[aria-checked=true] {
      opacity: 1;
    }

    &:active {
      transform: scale(0.9);
    }

    svg {
      display: block;
      width: 14px;
      height: 14px;
      overflow: visible;
    }

    .checkbox-box {
      fill: ${props.theme.accent};
      fill-opacity: 0;
      stroke: ${props.theme.text};
      stroke-width: 2;
      transition: fill-opacity 100ms ease-in-out, stroke 100ms ease-in-out;
    }

    .checkbox-tick {
      fill: none;
      stroke: ${props.theme.accentText};
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-dasharray: 14;
      stroke-dashoffset: 14;
      transition: stroke-dashoffset 200ms ease-in-out;
    }

    &[aria-checked=true] {
      .checkbox-box {
        fill-opacity: 1;
        stroke: ${props.theme.accent};
      }
      .checkbox-tick {
        stroke-dashoffset: 0;
      }
    }

    /* Static fallback for environments without inline SVG (e.g. SSR) */
    &:not(:has(svg)) {
      background-image: ${`url("data:image/svg+xml,%3Csvg width='14' height='14' viewBox='0 0 14 14' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath fill-rule='evenodd' clip-rule='evenodd' d='M3 0C1.34315 0 0 1.34315 0 3V11C0 12.6569 1.34315 14 3 14H11C12.6569 14 14 12.6569 14 11V3C14 1.34315 12.6569 0 11 0H3ZM3 2C2.44772 2 2 2.44772 2 3V11C2 11.5523 2.44772 12 3 12H11C11.5523 12 12 11.5523 12 11V3C12 2.44772 11.5523 2 11 2H3Z' fill='${props.theme.text.replace(
        /#/g,
        "%23"
      )}' /%3E%3C/svg%3E%0A");`}

      &[aria-checked=true] {
        background-image: ${`url(
            "data:image/svg+xml,%3Csvg width='14' height='14' viewBox='0 0 14 14' fill='none' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath fill-rule='evenodd' clip-rule='evenodd' d='M3 0C1.34315 0 0 1.34315 0 3V11C0 12.6569 1.34315 14 3 14H11C12.6569 14 14 12.6569 14 11V3C14 1.34315 12.6569 0 11 0H3ZM4.26825 5.85982L5.95873 7.88839L9.70003 2.9C10.0314 2.45817 10.6582 2.36863 11.1 2.7C11.5419 3.03137 11.6314 3.65817 11.3 4.1L6.80002 10.1C6.41275 10.6164 5.64501 10.636 5.2318 10.1402L2.7318 7.14018C2.37824 6.71591 2.43556 6.08534 2.85984 5.73178C3.28412 5.37821 3.91468 5.43554 4.26825 5.85982Z' fill='${props.theme.accent.replace(
              /#/g,
              "%23"
            )}' /%3E%3C/svg%3E%0A"
        )`};
      }
    }
  }

  &:has(p:dir(rtl)) {
    .checkbox {
      margin: 0 0 0 0.5em;
    }
  }
}

li p:first-child {
  margin: 0;
  word-break: break-word;
}

/* Space block images in list items like top-level blocks */
li .component-image:has(> .image:not(.image-icon, .image-left-50, .image-right-50)) {
  margin: .5em 0;
}

hr {
  position: relative;
  height: 1em;
  border: 0;
  clear: both;
}

hr::before {
  content: "";
  display: block;
  position: absolute;
  border-top: 1px solid ${props.theme.divider};
  top: 0.5em;
  left: 0;
  right: 0;
}

hr.page-break {
  page-break-after: always;
}

hr.page-break::before {
  border-top: 1px dashed ${props.theme.divider};
}

hr.ProseMirror-selectednode::before {
  border-top-color: ${props.theme.text};
}

.math-inline .math-src .ProseMirror,
code {
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;

  border-radius: 4px;
  border: 1px solid ${props.theme.codeBorder};
  background: ${props.theme.codeBackground};
  padding: 3px 4px;
  color: ${props.theme.code};
  font-family: ${props.theme.fontFamilyMono};
  font-size: 90%;

  &.inline {
    color: ${props.theme.codeKeyword};
  }

  .${EditorStyleHelper.codeWord} {
    @media (min-width: ${breakpoints.tablet}px) {
      white-space: nowrap;
    }
  }
}

mark {
  border-radius: 1px;
  padding: 2px 0;
  color: ${props.theme.text};

  a {
    color: ${props.theme.text};
  }
}

.external-link {
  cursor: pointer;
  display: inline-block;
  position: relative;
  top: 2px;
  width: 16px;
  height: 16px;
}

.${EditorStyleHelper.codeBlock} {
  position: relative;
  font-size: 90%;
  border-radius: ${EditorStyleHelper.blockRadius};

  &:hover .${EditorStyleHelper.codeBlockToggle} button,
  &:focus-within .${EditorStyleHelper.codeBlockToggle} button {
    opacity: 1;
  }
}

.${EditorStyleHelper.codeBlock}[data-language=none],
.${EditorStyleHelper.codeBlock}[data-language=markdown] {
  pre code {
    color: ${props.theme.text};
  }
}

.${EditorStyleHelper.codeBlock}[data-language=mermaid],
.${EditorStyleHelper.codeBlock}[data-language=mermaidjs] {
  ${
    !props.staticHTML &&
    css`
      pre {
        border-bottom-left-radius: 0;
        border-bottom-right-radius: 0;
        margin-bottom: -20px;
        overflow: hidden;
      }
    `
  }

  &:is(.code-active)
    + .${EditorStyleHelper.mermaidDiagram}:not(.parse-error):not(.empty) {
    cursor: zoom-in;
  }

  // Hide code without display none so toolbar can still be positioned against it
  &:not(.code-active) {
    height: ${props.staticHTML || props.readOnly ? "auto" : "0"};
    margin: 0.5em 0 -0.75em 0px;
    overflow: hidden;
    position: relative;
  }

  &.ProseMirror-selectednode {
    outline: none;

    & + .${EditorStyleHelper.mermaidDiagram} {
      &:not(.parse-error):not(.empty) {
        cursor: zoom-in;
      }
      outline: 2px solid ${props.theme.selected};
    }
  }
}

.ProseMirror[contenteditable="false"] .${EditorStyleHelper.codeBlock}[data-language=mermaid],
.ProseMirror[contenteditable="false"] .${EditorStyleHelper.codeBlock}[data-language=mermaidjs] {
    height: 0;
    overflow: hidden;

    & + .${EditorStyleHelper.mermaidDiagram}:not(.parse-error):not(.empty) {
      cursor: zoom-in;
    }
}

.ProseMirror.exported {
    .${EditorStyleHelper.codeBlock}[data-language=mermaid],
    .${EditorStyleHelper.codeBlock}[data-language=mermaidjs] {
        height: auto;
        overflow: visible;

        .${EditorStyleHelper.codeBlockLineNumber} {
          display: none;
        }
    }

    .${EditorStyleHelper.mermaidDiagram} {
        display: none;
    }
}

.${EditorStyleHelper.codeBlock}.with-line-wrap {
  pre {
    white-space: pre-wrap;
    word-break: break-all;
  }
}

.${EditorStyleHelper.codeBlock}.with-line-numbers {
  pre {
    // Position line numbers against the block, so they stay in place when
    // the code scrolls horizontally.
    position: static;
    padding-left: calc(var(--line-number-gutter-width, 0) * 1em + 1.5em);
  }

  code {
    counter-reset: line;
  }

  .${EditorStyleHelper.codeBlockLineNumber} {
    position: absolute;
    left: 1px;
    box-sizing: content-box;
    width: calc(var(--line-number-gutter-width, 0) * 1em + .25em);
    padding: 0 0.75em 0 0.5em;
    color: ${props.theme.textTertiary};
    background: ${props.theme.codeBackground};
    text-align: right;
    font-variant-numeric: tabular-nums;
    user-select: none;
    pointer-events: none;

    &::before {
      counter-increment: line;
      content: counter(line);
    }
  }
}

.${EditorStyleHelper.codeBlock}.collapsed {
  overflow: clip;

  pre {
    pointer-events: none;
    max-height: calc(10 * 1.4em + 0.75em);
    overflow: hidden;
  }

  &::before {
    content: "";
    position: absolute;
    bottom: 1px;
    left: 1px;
    right: 1px;
    height: 120px;
    z-index: 1;
    pointer-events: none;
    border-radius: 0 0 4px 4px;
    background: linear-gradient(
      to bottom,
      ${transparentize(1, props.theme.codeBackground)} 0%,
      ${transparentize(0.2, props.theme.codeBackground)} 70%,
      ${props.theme.codeBackground} 100%
    );
  }

  @media print {
    overflow: visible;

    pre {
      max-height: none;
      overflow: visible;
    }

    &::before {
      display: none;
    }
  }
}

// Covers the block so the button can stick to the bottom of the viewport
// while the block is in view.
.${EditorStyleHelper.codeBlockToggle} {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  pointer-events: none;
  user-select: none;

  @media print {
    display: none !important;
  }
}

.${EditorStyleHelper.codeBlockToggle} button {
  display: inline-flex;
  align-items: center;
  position: sticky;
  bottom: 16px;
  margin: 0 0 16px;
  padding: 0 8px;
  border: 0;
  border-radius: 100px;
  background: ${props.theme.background};
  color: ${props.theme.buttonNeutralText};
  box-shadow: rgba(0, 0, 0, 0.07) 0px 1px 2px, ${props.theme.buttonNeutralBorder} 0 0 0 1px inset;
  font-size: 13px;
  font-weight: 500;
  height: 24px;
  cursor: var(--pointer);
  user-select: none;
  appearance: none !important;
  opacity: 0;
  transition: opacity 150ms ease;
  pointer-events: auto;

  &:hover {
    background: ${props.theme.backgroundSecondary};
  }
}

.${EditorStyleHelper.mermaidDiagram} {
  ${diagramTheme(props.theme)}
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0.75em 0;
  min-height: 1.6em;
  border-radius: ${EditorStyleHelper.blockRadius};
  padding: 8px;
  user-select: none;
  cursor: default;

  @media print {
    ${diagramTheme(light)}
  }

  &.empty {
    font-family: ${props.theme.fontFamilyMono};
    font-size: 14px;
    color: ${props.theme.placeholder};
  }

  &.parse-error {
    font-family: ${props.theme.fontFamilyMono};
    font-size: 14px;
    color: ${props.theme.brand.red};
  }
}

pre {
  display: block;
  overflow-x: auto;
  padding: 0.75em 1em;
  line-height: 1.4em;
  position: relative;
  background: ${props.theme.codeBackground};
  border-radius: 4px;
  border: 1px solid ${props.theme.codeBorder};
  margin: .5em 0;

  -webkit-font-smoothing: initial;
  font-family: ${props.theme.fontFamilyMono};
  direction: ltr;
  text-align: left;
  white-space: pre;
  word-spacing: normal;
  word-break: normal;
  -moz-tab-size: 4;
  -o-tab-size: 4;
  tab-size: 4;
  -webkit-hyphens: none;
  -moz-hyphens: none;
  -ms-hyphens: none;
  hyphens: none;
  color: ${props.theme.code};

  code {
    font-size: inherit;
    background: none;
    padding: 0;
    border: 0;
  }
}

table {
  width: 100%;
  border-collapse: separate;
  border-radius: ${EditorStyleHelper.blockRadius};
  box-sizing: border-box;
  border: 1px solid ${props.theme.divider};
  border-left: 0;
  border-spacing: 0;

  * {
    box-sizing: border-box;
  }

  tr {
    position: relative;
    border-bottom: 1px solid ${props.theme.divider};
    border-color: inherit;
  }

  td,
  th {
    position: relative;
    vertical-align: top;
    position: relative;
    padding: 4px 8px;
    text-align: start;
    font-weight: normal;
    border-left: 1px solid ${props.theme.divider};
    border-top: 1px solid ${props.theme.divider};
  }

  th {
    background: ${props.theme.background};
    background-image: linear-gradient(
      ${transparentize(0.75, props.theme.divider)},
      ${transparentize(0.75, props.theme.divider)}
    );
    color: ${props.theme.textSecondary};
    font-weight: 500;
  }

  tr:first-child th,
  tr:first-child td {
    border-top: 0;
  }
  tr:first-child th[data-first-column],
  tr:first-child td[data-first-column] {
    border-top-left-radius: ${EditorStyleHelper.blockRadius};
  }
  th[data-first-column][data-last-row],
  td[data-first-column][data-last-row] {
    border-bottom-left-radius: ${EditorStyleHelper.blockRadius};
  }
  tr:first-child th[data-last-column],
  tr:first-child td[data-last-column] {
    border-top-right-radius: ${EditorStyleHelper.blockRadius};
  }
  th[data-last-column][data-last-row],
  td[data-last-column][data-last-row] {
    border-bottom-right-radius: ${EditorStyleHelper.blockRadius};
  }

  // When filters hide the last row, the last visible row rounds the corners.
  tr:not(.${EditorStyleHelper.tableRowFiltered}):not(:has(~ tr:not(.${EditorStyleHelper.tableRowFiltered}))) {
    > [data-first-column] {
      border-bottom-left-radius: ${EditorStyleHelper.blockRadius};
    }
    > [data-last-column] {
      border-bottom-right-radius: ${EditorStyleHelper.blockRadius};
    }
  }

  /* keeps the insert button above the grips of neighboring cells */
  td:has(.${EditorStyleHelper.tableAddRow}:hover, .${EditorStyleHelper.tableAddColumn}:hover),
  th:has(.${EditorStyleHelper.tableAddRow}:hover, .${EditorStyleHelper.tableAddColumn}:hover) {
    z-index: 11;
  }

  td .component-embed {
    padding: 4px 0;
  }

  ${
    !props.staticHTML &&
    css`
      @media screen {
        [data-narrow]:not(.${EditorStyleHelper.tableCellActive}) > p {
          display: -webkit-box;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 3;
          overflow: hidden;
        }
      }
    `
  }

  td[data-bgcolor],
  th[data-bgcolor] {
    color: var(--cell-text-color, ${props.theme.text});
    background: linear-gradient(var(--cell-bg-color), var(--cell-bg-color)), linear-gradient(${props.theme.background}, ${props.theme.background});

    p, a, p a {
      color: var(--cell-text-color, inherit);
    }

    a, p a {
      text-decoration: underline;
      text-decoration-color: var(--cell-text-color, inherit);
    }
  }

  .selectedCell {
    /* Using box-shadow inset instead of background to allow overlay on cell background colors */
    box-shadow: inset 0 0 0 9999px ${props.theme.tableSelectedBackground};

    /* fixes Firefox background color painting over border:
      * https://bugzilla.mozilla.org/show_bug.cgi?id=688556 */
    background-clip: padding-box;

    @media print {
      box-shadow: none;
    }
  }

  .${EditorStyleHelper.tableAddRow},
  .${EditorStyleHelper.tableAddColumn} {
    display: block;
    position: absolute;
    background: ${props.theme.accent};
    cursor: var(--pointer);

    /* above the grips while the insert line is shown */
    &:hover {
      z-index: 11;
    }

    &:hover::after {
      width: 16px;
      height: 16px;
      z-index: 20;
      background-color: ${props.theme.accent};
      background-size: 16px 16px;
      background-position: 50% 50%;
      background-image: url("data:image/svg+xml;base64,${btoa(
        '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M12 5C11.4477 5 11 5.44772 11 6V11H6C5.44772 11 5 11.4477 5 12C5 12.5523 5.44772 13 6 13H11V18C11 18.5523 11.4477 19 12 19C12.5523 19 13 18.5523 13 18V13H18C18.5523 13 19 12.5523 19 12C19 11.4477 18.5523 11 18 11H13V6C13 5.44772 12.5523 5 12 5Z" fill="white"/></svg>'
      )}")
    }

    // extra clickable area
    &::before {
      content: "";
      display: block;
      cursor: var(--pointer);
      position: absolute;
      width: 24px;
      height: 24px;
    }
  }

  .${EditorStyleHelper.tableAddRow} {
    bottom: calc(var(--span-end, 0%) - 1px);
    left: -10px;
    width: 0;
    height: 2px;
    z-index: 1;

    &::after {
      content: "";
      position: absolute;
      bottom: -1px;
      left: -10px;
      width: 4px;
      height: 4px;
      display: ${props.readOnly ? "none" : "block"};
      border-radius: 100%;
      background-color: var(--table-grip, ${props.theme.divider});
    }

    &:hover {
      width: calc(var(--table-width) - ${EditorStyleHelper.padding * 1.5}px - 6px);
    }

    &:hover::after {
      bottom: -7.5px;
      left: -16px;
    }

    // extra clickable area
    &::before {
      bottom: -12px;
      left: -18px;
    }

    &.first {
      bottom: auto;
      top: -1px;

      &::before {
        bottom: auto;
        top: -12px;
      }
    }
  }

  .${EditorStyleHelper.tableAddColumn} {
    top: -10px;
    right: calc(var(--span-end, 0%) - 1px);
    width: 2px;
    height: 0;
    /* above the column grips, the clickable area is only the gap above them */
    z-index: 3;

    &::after {
      content: "";
      position: absolute;
      top: -10px;
      right: -1px;
      width: 4px;
      height: 4px;
      display: ${props.readOnly ? "none" : "block"};
      border-radius: 100%;
      background-color: var(--table-grip, ${props.theme.divider});
    }

    &:hover {
      height: calc(var(--table-height) - ${EditorStyleHelper.padding}px);
    }

    &:hover::after {
      top: -16px;
      right: -7px;
    }

    // extra clickable area
    &::before {
      top: -12px;
      right: -7px;
      width: 16px;
      height: 8px;
    }

    &.first {
      right: auto;
      left: -1px;

      &::before {
        right: auto;
        left: -7px;
      }
    }
  }

  .${EditorStyleHelper.tableGripColumn} {
    /* usage of ::after for all of the table grips works around a bug in
     * prosemirror-tables that causes Safari to hang when selecting a cell
     * in an empty table:
     * https://github.com/ProseMirror/prosemirror/issues/947 */
    &::after {
      content: "";
      cursor: grab;
      position: absolute;
      top: -14px;
      left: var(--span-start, 0);
      width: var(--span-size, 100%);
      height: 6px;
      /* transparent border increases the clickable area */
      border: solid transparent;
      border-width: 4px 0;
      background-clip: padding-box;
      background-color: var(--table-grip, ${props.theme.divider});
      display: ${props.readOnly ? "none" : "block"};
      /* above the add column controls so narrow columns stay draggable */
      z-index: 2;
    }

    &:hover::after {
      background-color: ${props.theme.text};
    }

    body.${EditorStyleHelper.tableDragging} &:hover::after {
      background-color: var(--table-grip, ${props.theme.divider});
    }
    &.first::after {
      border-top-left-radius: 3px 7px;
      border-bottom-left-radius: 3px 7px;
    }
    &.last::after {
      border-top-right-radius: 3px 7px;
      border-bottom-right-radius: 3px 7px;
    }
    &.selected::after {
      background-color: ${props.theme.tableSelected};
    }
  }

  .${EditorStyleHelper.tableGripRow} {
    &::after {
      content: "";
      cursor: grab;
      position: absolute;
      left: -14px;
      top: var(--span-start, 0);
      height: var(--span-size, 100%);
      width: 6px;
      /* transparent border increases the clickable area */
      border: solid transparent;
      border-width: 0 4px;
      background-clip: padding-box;
      background-color: var(--table-grip, ${props.theme.divider});
      display: ${props.readOnly ? "none" : "block"};
      /* above the add row controls so short rows stay draggable */
      z-index: 2;
    }

    &:hover::after {
      background-color: ${props.theme.text};
    }

    body.${EditorStyleHelper.tableDragging} &:hover::after {
      background-color: var(--table-grip, ${props.theme.divider});
    }
    &.first::after {
      border-top-left-radius: 7px 3px;
      border-top-right-radius: 7px 3px;
    }
    &.last::after {
      border-bottom-left-radius: 7px 3px;
      border-bottom-right-radius: 7px 3px;
    }
    &.selected::after {
      background-color: ${props.theme.tableSelected};
    }
  }

  .${EditorStyleHelper.tableGrip} {
    &::after {
      content: "";
      cursor: var(--pointer);
      width: 12px;
      height: 12px;
      border-radius: 50%;
      /* transparent border increases the clickable area */
      border: 4px solid transparent;
      background-clip: padding-box;
      background-color: var(--table-grip, ${props.theme.divider});
      box-shadow: inset 0 0 0 2px var(--table-grip-border, ${props.theme.background});
      position: absolute;
      top: -17px;
      left: -17px;
      display: ${props.readOnly ? "none" : "block"};
      z-index: 10;
    }

    &:hover::after {
      background-color: ${props.theme.text};
    }
    &.selected::after {
      background-color: ${props.theme.tableSelected};
    }
    &.dragging::after {
      background-color: ${props.theme.accent};
      opacity: 0.5;
    }
  }

  .${EditorStyleHelper.tableAddRow},
  .${EditorStyleHelper.tableAddColumn},
  .${EditorStyleHelper.tableGrip},
  .${EditorStyleHelper.tableGripColumn},
  .${EditorStyleHelper.tableGripRow} {
    @media print {
      display: none;
    }
  }
}

.${EditorStyleHelper.tableDragDropIndicator} {
  position: absolute;
  background: ${props.theme.accent};
  pointer-events: none;
  z-index: 100;
  opacity: 0;
  transition: opacity 100ms ease-in-out;

  &.active {
    opacity: 1;
  }

  &[data-type="row"] {
    height: 2px;
    border-radius: 1px;
  }

  &[data-type="column"] {
    width: 2px;
    border-radius: 1px;
  }
}

.${EditorStyleHelper.tableGripRow},
.${EditorStyleHelper.tableGripColumn} {
  &.dragging::after {
    cursor: grabbing;
    background-color: ${props.theme.accent};
    opacity: 0.5;
  }
}

.${EditorStyleHelper.tableDragIndicatorLeft},
.${EditorStyleHelper.tableDragIndicatorRight} {
  position: absolute;
  top: 0;
  width: 2px;
  height: calc(var(--table-height) - ${EditorStyleHelper.padding}px - 10px);
  background: ${props.theme.accent};
  z-index: 100;
  pointer-events: none;
}

.${EditorStyleHelper.tableDragIndicatorLeft} {
  left: -1px;
}

.${EditorStyleHelper.tableDragIndicatorRight} {
  right: -1px;
}

.${EditorStyleHelper.tableDragIndicatorTop},
.${EditorStyleHelper.tableDragIndicatorBottom} {
  position: absolute;
  left: 0;
  height: 2px;
  width: calc(var(--table-width) - ${EditorStyleHelper.padding * 2}px - 2px);
  background: ${props.theme.accent};
  z-index: 100;
  pointer-events: none;
}

.${EditorStyleHelper.tableDragIndicatorTop} {
  top: -1px;
}

.${EditorStyleHelper.tableDragIndicatorBottom} {
  bottom: -1px;
}

.${EditorStyleHelper.table} {
  position: relative;
  /* stops the negative margin of the scroll area from moving the wrapper over the block above */
  display: flow-root;

  // The browser moves the header row in the same frame as the scroll, a scroll
  // listener is always one frame behind.
  @supports (animation-timeline: view()) {
    view-timeline: --sticky-table-header block;
    view-timeline-inset: var(--header-offset, ${HEADER_HEIGHT}px) 0px;

    > .${EditorStyleHelper.tableScrollable} > table > tbody > tr:first-child > th {
      animation: ${stickyTableHeader} linear both;
      animation-timeline: --sticky-table-header;
      animation-range:
        exit-crossing var(--sticky-header-start, 0px)
        exit-crossing calc(var(--sticky-header-start, 0px) + var(--sticky-header-travel, 0px));
    }
  }
}

table .${EditorStyleHelper.table} > .${EditorStyleHelper.tableScrollable} > table > tbody > tr:first-child > th {
  animation: none;
}

.${EditorStyleHelper.tableRowFiltered} {
  display: none;
}

// Buttons without a filter are transparent rather than hidden, so that they
// stay in the tab order and are announced by screen readers.
.${EditorStyleHelper.tableFilterButton} {
  display: block;
  opacity: 0;
  pointer-events: none;
  position: absolute;
  top: 50%;
  inset-inline-end: 4px;
  translate: 0 -50%;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: ${props.theme.backgroundSecondary};
  color: inherit;
  cursor: var(--pointer);
  z-index: 1;

  &::before {
    content: "";
    position: absolute;
    inset: 2px;
    background-color: currentColor;
    mask: url("data:image/svg+xml;base64,${btoa(
      '<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><rect x="5" y="7" width="14" height="2" rx="1"/><rect x="7.5" y="11" width="9" height="2" rx="1"/><rect x="10" y="15" width="4" height="2" rx="1"/></svg>'
    )}") center / contain no-repeat;
  }

  &.active::before {
    background-color: ${props.theme.text};
  }

  &.active,
  &.expanded,
  &:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }

  @media print {
    display: none !important;
  }
}

th:hover > .${EditorStyleHelper.tableFilterButton} {
  opacity: 1;
  pointer-events: auto;
}

// Without hover, readers have no column menu to filter from.
${
  props.readOnly
    ? `
@media (hover: none) {
  .${EditorStyleHelper.tableFilterButton} {
    opacity: 1;
    pointer-events: auto;
  }
}
`
    : ""
}

th:has(> .${EditorStyleHelper.tableFilterButton}.active) {
  padding-inline-end: 28px;
}

.${EditorStyleHelper.tableFilterBar} {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  margin-top: 4px;
  font-size: 14px;
  color: ${props.theme.textTertiary};
  user-select: none;

  button {
    padding: 0 4px;
    border: 0;
    border-radius: 4px;
    background: none;
    font: inherit;
    color: ${props.theme.textSecondary};
    cursor: var(--pointer);

    &:hover,
    &:focus-visible {
      color: ${props.theme.text};
      background: ${props.theme.backgroundSecondary};
    }
  }

  ${
    props.readOnly
      ? `
  &.inactive,
  .save {
    display: none;
  }
  `
      : ""
  }

  @media print {
    display: none;
  }
}

.${EditorStyleHelper.tableStickyHeader} {
  > .${EditorStyleHelper.tableScrollable} > table > tbody > tr:first-child {
    position: relative;
    z-index: 2;

    > th {
      // Safari requires the header cell to have raised z-index too
      z-index: 2;
    }
  }

  > .${EditorStyleHelper.tableScrollable} > table > tbody > tr:first-child > th {
    @supports not (animation-timeline: view()) {
      transform: translateY(calc(var(--header-offset, ${HEADER_HEIGHT}px) + var(--sticky-scroll-offset, 0px)));
    }

    // Mask content scrolling past the top of the header (first shadow) and draw
    // the divider below it (second shadow). Using box-shadow rather than a real
    // border avoids changing the row height when the sticky class toggles, which
    // otherwise causes a flicker loop at the bottom of the table via scroll anchoring.
    box-shadow: 0 -1px 0 ${props.theme.divider}, 0 1px 0 ${props.theme.divider};
    border-radius: 0 !important;

    .${EditorStyleHelper.tableGripColumn},
    .${EditorStyleHelper.tableAddColumn},
    .${EditorStyleHelper.tableAddRow},
    .${EditorStyleHelper.tableGrip} {
      display: none;
    }
  }

  > .${EditorStyleHelper.tableGrip} {
    display: none;
  }
}

.${EditorStyleHelper.tableStickyColumn} {
  // The padding of the scroll container also holds the column back, so the
  // column stops at the same place it sits when the table is not scrolled.
  > .${EditorStyleHelper.tableScrollable} > table > tbody > tr > th[data-first-column] {
    position: sticky;
    left: 0;
    z-index: 1;
  }

  // The first cell is part of both the sticky row and column, so it goes above both.
  &.${EditorStyleHelper.tableStickyHeader} > .${EditorStyleHelper.tableScrollable} > table > tbody > tr:first-child > th[data-first-column] {
    z-index: 3;
  }

  // Move the scroll shadow from the edge of the table to the edge of the column.
  &.${EditorStyleHelper.tableShadowLeft} {
    &::before {
      box-shadow: none;
    }

    > .${EditorStyleHelper.tableScrollable} > table > tbody > tr > th[data-first-column]::after {
      content: "";
      position: absolute;
      top: -1px;
      bottom: -1px;
      right: -${EditorStyleHelper.padding}px;
      width: ${EditorStyleHelper.padding}px;
      pointer-events: none;
      box-shadow: 16px 0 16px -16px inset rgba(0, 0, 0, ${
        props.theme.isDark ? 1 : 0.25
      });
    }
  }
}

.${EditorStyleHelper.tableScrollable} {
  position: relative;
  margin: ${props.readOnly ? "-.5em" : `-${TABLE_CONTROLS_HEIGHT}px`} ${-EditorStyleHelper.padding}px -0.5em;
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
  overflow-y: hidden;
  overflow-x: auto;
  overflow-anchor: none;
  padding-top: ${props.readOnly ? ".5em" : `${TABLE_CONTROLS_HEIGHT}px`};
  padding-bottom: .5em;
  padding-left: ${EditorStyleHelper.padding}px;
  padding-right: ${EditorStyleHelper.padding}px;
  transition: border 250ms ease-in-out 0s;

  ${
    props.readOnly
      ? ""
      : `
  /* the padding overlaps the block above, which must stay clickable */
  pointer-events: none;

  /* keeps the scrollbar visible and draggable after the pointer comes from the table */
  &:hover {
    pointer-events: auto;
  }

  /* fades the block above behind the controls, it does not scroll with the table */
  &:has(.${EditorStyleHelper.tableGripColumn}) {
    background: linear-gradient(${transparentize(1, props.theme.background)}, ${transparentize(0.15, props.theme.background)} 50%) 0 0 / 100% ${TABLE_CONTROLS_HEIGHT}px no-repeat;
  }

  > table {
    pointer-events: auto;
  }
  `
  }

  &:hover {
    scrollbar-color: ${props.theme.scrollbarThumb} ${
      props.theme.scrollbarBackground
    };
  }

  & ::-webkit-scrollbar {
    height: 14px;
    background-color: transparent;
  }

  &:hover ::-webkit-scrollbar {
    background-color: ${props.theme.scrollbarBackground};
  }

  & ::-webkit-scrollbar-thumb {
    background-color: transparent;
    border: 3px solid transparent;
    border-radius: 7px;
  }

  &:hover ::-webkit-scrollbar-thumb {
    background-color: ${props.theme.scrollbarThumb};
    border-color: ${props.theme.scrollbarBackground};
  }
}

.${EditorStyleHelper.tableShadowLeft}::before,
.${EditorStyleHelper.tableShadowRight}::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: -1em;
  width: 32px;
  z-index: 20;
  transition: box-shadow 250ms ease-in-out;
  border: 0px solid transparent;
  pointer-events: none;
}

/* also covers the column grips above the table */
.${EditorStyleHelper.tableShadowLeft}:has(.${EditorStyleHelper.tableGripColumn})::before,
.${EditorStyleHelper.tableShadowRight}:has(.${EditorStyleHelper.tableGripColumn})::after {
  top: -10px;
}

.${EditorStyleHelper.tableShadowLeft}::before {
  left: -${EditorStyleHelper.padding}px;
  right: auto;
  box-shadow: 16px 0 16px -16px inset rgba(0, 0, 0, ${
    props.theme.isDark ? 1 : 0.25
  });
  border-left: ${EditorStyleHelper.padding}px solid ${props.theme.background};
}

.${EditorStyleHelper.tableShadowRight}::after {
  right: -${EditorStyleHelper.padding}px;
  left: auto;
  box-shadow: -16px 0 16px -16px inset rgba(0, 0, 0, ${
    props.theme.isDark ? 1 : 0.25
  });
  border-right: ${EditorStyleHelper.padding}px solid ${props.theme.background};
}

.block-menu-trigger {
  opacity: 0;
  pointer-events: none;
  display: ${props.readOnly ? "none" : "inline"};
  width: 24px;
  height: 24px;
  color: ${props.theme.textSecondary};
  background: none;
  position: absolute;
  transition: color 150ms cubic-bezier(0.175, 0.885, 0.32, 1.275),
    opacity 150ms ease-in-out;
  outline: none;
  border: 0;
  padding: 0;
  margin-top: 1px;
  margin-${props.$rtl ? "right" : "left"}: -28px;
  border-radius: 4px;

  &:hover,
  &:focus {
    cursor: var(--pointer);
    color: ${props.theme.text};
    background: ${props.theme.backgroundSecondary};
  }
}

.ProseMirror[contenteditable="true"]:focus-within,
.ProseMirror-focused .block-menu-trigger,
.block-menu-trigger:active,
.block-menu-trigger:focus {
  opacity: 1;
  pointer-events: initial;
}

.ProseMirror-gapcursor {
  display: none;
  pointer-events: none;
  position: absolute;
}

.ProseMirror-gapcursor::after {
  content: "";
  display: block;
  position: absolute;
  top: -2px;
  width: 20px;
  height: 2px;
  background: ${props.theme.accent};
  border-radius: 1px;
  animation: ProseMirror-cursor-blink 1.1s steps(2, start) infinite;
}

@keyframes ProseMirror-cursor-blink {
  to {
    visibility: hidden;
  }
}

.ProseMirror-focused .ProseMirror-gapcursor {
  display: block;
}

del {
  color: ${props.theme.slate};
  text-decoration: strikethrough;
}

@media print {
  // The heading level labels are an editing affordance, but the same pseudo
  // element carries the heading prefix, which is content and must be printed.
  .placeholder::before,
  .block-menu-trigger,
  .${EditorStyleHelper.headingCopyLink},
  button.show-source-button,
  h1:not(.placeholder):not([data-heading-prefix])::before,
  h2:not(.placeholder):not([data-heading-prefix])::before,
  h3:not(.placeholder):not([data-heading-prefix])::before,
  h4:not(.placeholder):not([data-heading-prefix])::before,
  h5:not(.placeholder):not([data-heading-prefix])::before,
  h6:not(.placeholder):not([data-heading-prefix])::before {
    display: none;
  }

  .image {
    page-break-inside: avoid;
  }

  .${EditorStyleHelper.comment} {
    border: 0;
    background: none;
  }

  .page-break {
    opacity: 0;
  }

  pre {
    overflow-x: hidden;
    white-space: pre-wrap;
  }

  // A page cannot scroll, so wide tables drop their column widths and wrap
  // their content to fit the page instead of being cut off at the edge.
  .${EditorStyleHelper.tableScrollable} {
    overflow: visible;
  }

  table {
    width: 100% !important;
    min-width: 0 !important;
  }

  col {
    width: auto !important;
  }

  td,
  th {
    min-width: 0 !important;
    overflow-wrap: anywhere;

    .${EditorStyleHelper.codeWord} {
      white-space: normal;
    }
  }

  em,
  blockquote {
    font-family: "SF Pro Text", ${props.theme.fontFamily};
  }
}

li > .${EditorStyleHelper.toggleBlock} {
  position: relative;
  /* Nudge the toggle to visually align with the first line of list-item text.
     Keep this in em so it scales with the current font size. */
  top: 0.4em;
}

.${EditorStyleHelper.toggleBlock} {
  display: flex;
  /* Establish a positioning context so comment gutters on nested content anchor
     here (flush with the content column) rather than the padded .ProseMirror. */
  position: relative;

  &:focus-within {
    transition-delay: 0.1s;
  }

  &.${EditorStyleHelper.toggleBlockFolded} {
    &:dir(rtl) {
      --rotate-by: 90deg;
    }
    &:dir(ltr) {
      --rotate-by: -90deg;
    }
    /* Folded content is always included when printing */
    @media not print {
      /* The anchor of the title stays rendered so that links can scroll to it */
      > .${EditorStyleHelper.toggleBlockContent} > :not(.${EditorStyleHelper.toggleBlockHead}, .${EditorStyleHelper.headingPositionAnchor}:first-child) {
        display: none;
      }
      > .${EditorStyleHelper.toggleBlockButton} svg {
        transform: rotate(var(--rotate-by));
      }
    }
    > .${EditorStyleHelper.toggleBlockButton} {
      svg {
        pointer-events: none;
      }
      opacity: 1;
    }
  }

  > .${EditorStyleHelper.toggleBlockButton} {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;

    --line-height: var(--line-height-p);
    --font-size: var(--font-size-p);

    &:has(+ .${EditorStyleHelper.toggleBlockContent} > .${EditorStyleHelper.toggleBlockHead} > h1) {
      --line-height: calc(var(--line-height-h) + 0.2);
      --font-size: var(--font-size-h1);
    }

    &:has(+ .${EditorStyleHelper.toggleBlockContent} > .${EditorStyleHelper.toggleBlockHead} > h2) {
      --line-height: calc(var(--line-height-h) + 0.2);
      --font-size: var(--font-size-h2);
    }

    &:has(+ .${EditorStyleHelper.toggleBlockContent} > .${EditorStyleHelper.toggleBlockHead} > h3) {
      --line-height: calc(var(--line-height-h) + 0.2);
      --font-size: var(--font-size-h3);
    }

    &:has(+ .${EditorStyleHelper.toggleBlockContent} > .${EditorStyleHelper.toggleBlockHead} > h4) {
      --line-height: calc(var(--line-height-h) + 0.2);
      --font-size: var(--font-size-h4);
    }

    color: ${props.theme.text};
    opacity: 0.75;
    cursor: var(--pointer);
    background: none;
    outline: none;
    border: 0;
    margin: 0;
    padding: 0;
    height: calc(var(--line-height) * var(--font-size));
    width: 20px;
    overflow: unset;

    &:focus,
    &:hover {
      opacity: 1;
    }

    > svg {
      transition: transform 200ms ease-out;
      flex-shrink: 0;
    }
  }

  > .${EditorStyleHelper.toggleBlockContent} {
    > :is(:not(.${EditorStyleHelper.toggleBlockHead})) {
      margin-top: 0.5em;
    }
    > :is(:first-child) {
      margin-top: 0;
    }
    > .${EditorStyleHelper.toggleBlockHead} {
      /* The title acts as a fold/unfold control when the document is read-only */
      ${props.readOnly ? "cursor: var(--pointer);" : ""}

      > * {
        margin-top: 0;
      }

      /* When the title is a heading, match the placeholder text to its size */
      &.placeholder:has(> :is(h1, h2, h3, h4))::before {
        font-weight: 600;
      }
      &.placeholder:has(> h1)::before {
        font-size: var(--font-size-h1);
      }
      &.placeholder:has(> h2)::before {
        font-size: var(--font-size-h2);
      }
      &.placeholder:has(> h3)::before {
        font-size: var(--font-size-h3);
      }
      &.placeholder:has(> h4)::before {
        font-size: var(--font-size-h4);
      }
    }
    flex-grow: 1;
    overflow: unset;
    min-width: 0;
  }
}
`;

const EditorContainer = styled.div<Omit<Props, "theme">>`
  ${style}
  ${noticeStyle}
  ${mathStyle}
  ${codeMarkCursor}
  ${codeBlockStyle}
  ${diffStyle}
  ${findAndReplaceStyle}
  ${emailStyle}
  ${textStyle}
`;

export default EditorContainer;
