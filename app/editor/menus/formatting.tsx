import {
  BoldIcon,
  CodeIcon,
  Heading1Icon,
  Heading2Icon,
  BlockQuoteIcon,
  LinkIcon,
  StrikethroughIcon,
  OrderedListIcon,
  BulletedListIcon,
  TodoListIcon,
  InputIcon,
  HighlightIcon,
  CommentIcon,
  ItalicIcon,
  OutdentIcon,
  IndentIcon,
  CopyIcon,
  Heading3Icon,
  TableMergeCellsIcon,
  TableSplitCellsIcon,
  PaletteIcon,
  CollapseIcon,
} from "outline-icons";
import { v4 as uuidv4 } from "uuid";
import { colorLabel } from "./colorLabel";

import { getMarksBetween } from "@shared/editor/queries/getMarksBetween";
import { isInList } from "@shared/editor/queries/isInList";
import { isListActive } from "@shared/editor/queries/isListActive";
import { isMarkActive } from "@shared/editor/queries/isMarkActive";
import { isNodeActive } from "@shared/editor/queries/isNodeActive";
import { isWrapActive } from "@shared/editor/queries/isWrapActive";
import {
  MenuItemGroup,
  type MenuItem,
  type SelectionContext,
} from "@shared/editor/types";
import { metaDisplay } from "@shared/utils/keyboard";
import { t } from "i18next";
import CircleIcon from "~/components/Icons/CircleIcon";
import TextColorIcon from "~/components/Icons/TextColorIcon";
import {
  getColorSetForSelectedCells,
  hasCellSelectionBackground,
  hasNodeAttrMarkCellSelection,
  isMergedCellSelection,
  isMultipleCellSelection,
} from "@shared/editor/queries/table";
import type { CellSelection } from "prosemirror-tables";
import TableCell from "@shared/editor/nodes/TableCell";
import Highlight from "@shared/editor/marks/Highlight";
import TextColor from "@shared/editor/marks/TextColor";
import {
  findPreset,
  presetSwatch,
  type ThemedPresetColor,
} from "@shared/utils/color";
import type { Mark, MarkType } from "prosemirror-model";
import { DottedCircleIcon } from "~/components/Icons/DottedCircleIcon";

/**
 * Returns menu items for the default formatting selection toolbar.
 *
 * @param ctx - the current selection context.
 * @returns an array of menu items.
 */
export default function formattingMenuItems(ctx: SelectionContext): MenuItem[] {
  const {
    schema,
    state,
    isTemplate,
    isMobile,
    isTouch,
    isEmpty,
    isInCode,
    isInCodeBlock,
    isTableCell,
  } = ctx;

  // With a cursor rather than a range the highlight that matters is the one
  // that will be applied to the text typed next, which is not in the document.
  const findMark = (type: MarkType) =>
    isEmpty
      ? (state.storedMarks || state.selection.$from.marks()).find(
          (mark) => mark.type === type
        )
      : getMarksBetween(state.selection.from, state.selection.to, state).find(
          ({ mark }) => mark.type === type
        )?.mark;
  const highlight = findMark(schema.marks.highlight);
  const highlightColor: string =
    highlight?.attrs.color || Highlight.defaultColor.value;
  const highlightPreset = findPreset(Highlight.presetColors, highlightColor);
  const textColor = findMark(schema.marks.text_color);

  const cellSelectionHasBackground = isTableCell
    ? hasNodeAttrMarkCellSelection(
        state.selection as CellSelection,
        "background"
      )
    : false;

  const selectedCellsColorSet = getColorSetForSelectedCells(state.selection);
  const canFormat = !isInCodeBlock;

  // The block controls come first, so they are the ones on screen with a bare
  // cursor and the bar scrolls right to the text controls for a selection.
  return [
    {
      name: "heading",
      group: MenuItemGroup.block,
      tooltip: t("Heading"),
      shortcut: `⇧+Ctrl+1`,
      icon: <Heading1Icon />,
      active: isNodeActive(schema.nodes.heading, { level: 1 }),
      attrs: { level: 1 },
      visible: canFormat,
    },
    {
      name: "heading",
      group: MenuItemGroup.block,
      tooltip: t("Subheading"),
      shortcut: `⇧+Ctrl+2`,
      icon: <Heading2Icon />,
      active: isNodeActive(schema.nodes.heading, { level: 2 }),
      attrs: { level: 2 },
      visible: canFormat,
    },
    {
      name: "heading",
      group: MenuItemGroup.block,
      tooltip: t("Subheading"),
      shortcut: `⇧+Ctrl+3`,
      icon: <Heading3Icon />,
      active: isNodeActive(schema.nodes.heading, { level: 3 }),
      attrs: { level: 3 },
      visible: canFormat,
    },
    {
      name: "blockquote",
      group: MenuItemGroup.block,
      tooltip: t("Quote"),
      shortcut: `${metaDisplay}+]`,
      icon: <BlockQuoteIcon />,
      active: isWrapActive(schema.nodes.blockquote),
      attrs: { level: 2 },
      visible: !isInCodeBlock && !isTableCell,
    },
    {
      name: "separator",
    },
    {
      name: "mergeCells",
      group: MenuItemGroup.block,
      tooltip: t("Merge cells"),
      icon: <TableMergeCellsIcon />,
      visible: isMultipleCellSelection(state),
    },
    {
      name: "splitCell",
      group: MenuItemGroup.block,
      tooltip: t("Split cell"),
      icon: <TableSplitCellsIcon />,
      visible: isMergedCellSelection(state),
    },
    {
      name: "container_toggle",
      group: MenuItemGroup.block,
      icon: <CollapseIcon />,
      tooltip: t("Toggle block"),
      active: isNodeActive(schema.nodes.container_toggle),
      attrs: { id: uuidv4() },
      visible: canFormat,
    },
    {
      name: "separator",
    },
    {
      name: "checkbox_list",
      group: MenuItemGroup.block,
      tooltip: t("Todo list"),
      shortcut: `⇧+Ctrl+7`,
      icon: <TodoListIcon />,
      keywords: "checklist checkbox task",
      active: isListActive(schema.nodes.checkbox_list),
      visible: !isInCodeBlock && !isTableCell,
    },
    {
      name: "bullet_list",
      group: MenuItemGroup.block,
      tooltip: t("Bulleted list"),
      shortcut: `⇧+Ctrl+8`,
      icon: <BulletedListIcon />,
      active: isListActive(schema.nodes.bullet_list),
      visible: !isInCodeBlock && !isTableCell,
    },
    {
      name: "ordered_list",
      group: MenuItemGroup.block,
      tooltip: t("Ordered list"),
      shortcut: `⇧+Ctrl+9`,
      icon: <OrderedListIcon />,
      active: isListActive(schema.nodes.ordered_list),
      visible: !isInCodeBlock && !isTableCell,
    },
    {
      name: "outdentList",
      group: MenuItemGroup.block,
      tooltip: t("Outdent"),
      shortcut: `⇧+Tab`,
      icon: <OutdentIcon />,
      visible:
        (isTouch || isMobile) &&
        isInList(state, { types: ["ordered_list", "bullet_list"] }),
    },
    {
      name: "indentList",
      group: MenuItemGroup.block,
      tooltip: t("Indent"),
      shortcut: `Tab`,
      icon: <IndentIcon />,
      visible:
        (isTouch || isMobile) &&
        isInList(state, { types: ["ordered_list", "bullet_list"] }),
    },
    {
      name: "outdentCheckboxList",
      group: MenuItemGroup.block,
      tooltip: t("Outdent"),
      shortcut: `⇧+Tab`,
      icon: <OutdentIcon />,
      visible:
        (isTouch || isMobile) && isInList(state, { types: ["checkbox_list"] }),
    },
    {
      name: "indentCheckboxList",
      group: MenuItemGroup.block,
      tooltip: t("Indent"),
      shortcut: `Tab`,
      icon: <IndentIcon />,
      visible:
        (isTouch || isMobile) && isInList(state, { types: ["checkbox_list"] }),
    },
    {
      name: "separator",
      visible: !isInCodeBlock,
    },
    {
      name: "placeholder",
      group: MenuItemGroup.inline,
      tooltip: t("Placeholder"),
      icon: <InputIcon />,
      active: isMarkActive(schema.marks.placeholder),
      visible: isTemplate,
    },
    {
      name: "separator",
      visible: isTemplate,
    },
    {
      name: "strong",
      group: MenuItemGroup.inline,
      tooltip: t("Bold"),
      shortcut: `${metaDisplay}+B`,
      icon: <BoldIcon />,
      active: isMarkActive(schema.marks.strong),
      visible: canFormat,
    },
    {
      name: "em",
      group: MenuItemGroup.inline,
      tooltip: t("Italic"),
      shortcut: `${metaDisplay}+I`,
      icon: <ItalicIcon />,
      active: isMarkActive(schema.marks.em),
      visible: canFormat,
    },
    {
      name: "strikethrough",
      group: MenuItemGroup.inline,
      tooltip: t("Strikethrough"),
      shortcut: `${metaDisplay}+D`,
      icon: <StrikethroughIcon />,
      active: isMarkActive(schema.marks.strikethrough),
      visible: canFormat,
    },
    {
      group: MenuItemGroup.inline,
      tooltip: t("Background color"),
      icon:
        getColorSetForSelectedCells(state.selection).size > 1 ? (
          <CircleIcon color="rainbow" />
        ) : getColorSetForSelectedCells(state.selection).size === 1 ? (
          <CircleIcon
            retainColor
            color={presetSwatch(
              TableCell.presetColors,
              getColorSetForSelectedCells(state.selection).values().next().value
            )}
          />
        ) : (
          <PaletteIcon />
        ),
      visible: !isInCode && isTableCell,
      children: (): MenuItem[] => [
        {
          name: "toggleCellSelectionBackgroundAndCollapseSelection",
          label: t("None"),
          icon: <DottedCircleIcon retainColor color="transparent" />,
          active: () => (cellSelectionHasBackground ? false : true),
          attrs: { color: null },
        },
        ...TableCell.presetColors.map((preset) => ({
          name: "toggleCellSelectionBackgroundAndCollapseSelection",
          label: colorLabel(preset.value),
          icon: <CircleIcon retainColor color={preset.swatch} />,
          active: () =>
            hasCellSelectionBackground(
              state.selection as CellSelection,
              preset.value
            ),
          attrs: { color: preset.value },
        })),
        ...(selectedCellsColorSet.size === 1 &&
        !TableCell.isPresetColor(selectedCellsColorSet.values().next().value)
          ? [
              {
                name: "toggleCellSelectionBackgroundAndCollapseSelection",
                label: selectedCellsColorSet.values().next().value,
                icon: (
                  <CircleIcon
                    retainColor
                    color={selectedCellsColorSet.values().next().value}
                  />
                ),
                active: () => true,
                attrs: { color: selectedCellsColorSet.values().next().value },
              },
            ]
          : []),
      ],
    },
    {
      group: MenuItemGroup.inline,
      tooltip: t("Text color"),
      icon: (
        <TextColorIcon
          color={
            textColor?.attrs.color
              ? presetSwatch(TextColor.presetColors, textColor.attrs.color)
              : undefined
          }
        />
      ),
      active: () => !!textColor,
      visible: !isInCode && !isTableCell,
      children: (): MenuItem[] =>
        colorMenuItems({
          name: "text_color",
          type: schema.marks.text_color,
          mark: textColor,
          presets: TextColor.presetColors,
        }),
    },
    {
      group: MenuItemGroup.inline,
      tooltip: t("Highlight"),
      shortcut: `${metaDisplay}+⇧+H`,
      icon: highlight ? (
        <CircleIcon
          retainColor
          color={
            highlightPreset?.splitSwatch?.[0] ??
            presetSwatch(Highlight.presetColors, highlightColor)
          }
          secondaryColor={highlightPreset?.splitSwatch?.[1]}
        />
      ) : (
        <HighlightIcon />
      ),
      active: () => !!highlight,
      visible: !isInCode && !isTableCell,
      children: (): MenuItem[] =>
        colorMenuItems({
          name: "highlight",
          type: schema.marks.highlight,
          mark: highlight,
          presets: Highlight.presetColors,
        }),
    },
    {
      name: "code_inline",
      group: MenuItemGroup.inline,
      tooltip: t("Code"),
      shortcut: `${metaDisplay}+E`,
      icon: <CodeIcon />,
      active: isMarkActive(schema.marks.code_inline),
      visible: canFormat,
    },
    {
      name: "separator",
      visible: !isInCodeBlock,
    },
    {
      name: "addLink",
      group: MenuItemGroup.inline,
      tooltip: t("Create link"),
      shortcut: `${metaDisplay}+K`,
      icon: <LinkIcon />,
      attrs: { href: "" },
      active: isMarkActive(schema.marks.link, undefined, { exact: true }),
      // A link cannot be made without text to attach it to.
      visible: canFormat && !isEmpty,
    },
    {
      name: "comment",
      group: MenuItemGroup.inline,
      tooltip: t("Comment"),
      shortcut: `${metaDisplay}+⌥+M`,
      icon: <CommentIcon />,
      label: isInCodeBlock ? t("Comment") : undefined,
      active: isMarkActive(
        schema.marks.comment,
        { resolved: false },
        { exact: true }
      ),
    },
    {
      name: "separator",
      visible: isInCode && !isInCodeBlock && (!isMobile || !isEmpty),
    },
    {
      name: "copyToClipboard",
      group: MenuItemGroup.inline,
      icon: <CopyIcon />,
      tooltip: t("Copy"),
      shortcut: `${metaDisplay}+C`,
      // Copy acts on the selected text, so it has nothing to do without one.
      visible: isInCode && !isInCodeBlock && (!isMobile || !isEmpty),
    },
  ];
}

interface ColorMenuOptions {
  /** The name of the command that applies the mark. */
  name: string;
  /** The color mark type. */
  type: MarkType;
  /** The mark in the current selection, if any. */
  mark: Mark | undefined;
  /** The preset colors to offer. */
  presets: ThemedPresetColor[];
}

/**
 * Returns menu items to apply, change or remove a color mark.
 *
 * @param options - the color mark and the colors to offer.
 * @returns an array of menu items.
 */
function colorMenuItems({
  name,
  type,
  mark,
  presets,
}: ColorMenuOptions): MenuItem[] {
  const current: string | undefined = mark?.attrs.color ?? undefined;
  // Custom colors can no longer be picked, but existing ones are still shown.
  const currentPreset = current ? findPreset(presets, current) : undefined;
  const isCustom = !!current && !currentPreset;

  return [
    ...(mark
      ? [
          {
            name,
            label: t("None"),
            icon: <DottedCircleIcon retainColor color="transparent" />,
            active: () => false,
            attrs: { color: current ?? null },
          },
        ]
      : []),
    ...presets.map((preset) => {
      // A preset that an earlier version stored as hex matches by that value,
      // so that it shows as active and toggles off.
      const color =
        preset === currentPreset && current ? current : preset.value;

      return {
        name,
        label: colorLabel(preset.value),
        icon: (
          <CircleIcon
            retainColor
            color={preset.splitSwatch?.[0] ?? preset.swatch}
            secondaryColor={preset.splitSwatch?.[1]}
          />
        ),
        active: isMarkActive(type, { color }),
        attrs: { color },
      };
    }),
    ...(current && isCustom
      ? [
          {
            name,
            label: current,
            icon: <CircleIcon retainColor color={current} />,
            active: () => true,
            attrs: { color: current },
          },
        ]
      : []),
  ];
}
