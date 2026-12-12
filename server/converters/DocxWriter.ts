import type {
  IParagraphOptions,
  IRunOptions,
  ParagraphChild,
  NumberingDefinition,
} from "docx";
import {
  AlignmentType,
  BorderStyle,
  LineRuleType,
  CheckBox,
  Document as DocxDocument,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Math as DocxMath,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from "docx";
import { latexToMath } from "docx/math";
import { mix, parseToRgb } from "polished";
import type { Mark, Node as ProsemirrorNode } from "prosemirror-model";
import { HeadingPrefixHelper } from "@shared/editor/extensions/HeadingPrefix";
import type { NodeAttrMark } from "@shared/editor/types";
import { light as theme } from "@shared/styles/theme";
import { HeadingPrefixStyle, MentionType } from "@shared/types";
import type { ThemedPresetColor } from "@shared/utils/color";
import {
  findPreset,
  highlightPresets,
  textColorPresets,
  validateColorHex,
} from "@shared/utils/color";
import Logger from "@server/logging/Logger";
import parseAttachmentIds from "@server/utils/parseAttachmentIds";

/** An image to embed, keyed by attachment id in `DocxOptions.images`. */
export interface DocxImage {
  /** The image data. */
  data: Buffer;
  /** The image format. */
  type: "png" | "jpg" | "gif";
  /** The width in pixels. */
  width: number;
  /** The height in pixels. */
  height: number;
}

/** Options for converting a document to Word. */
export interface DocxOptions {
  /** The document title, written as the first paragraph. */
  title: string;
  /** The URL that relative links are resolved against. */
  baseUrl: string;
  /** Images to embed, keyed by attachment id. Other images become links. */
  images: Map<string, DocxImage>;
  /** The heading numbering style, if the document uses one. */
  headingPrefix?: HeadingPrefixStyle;
}

/**
 * Converts a ProseMirror document to a Word (.docx) file.
 *
 * @param doc the document to convert.
 * @param options conversion options.
 * @returns the .docx file contents.
 */
export async function toDocx(
  doc: ProsemirrorNode,
  options: DocxOptions
): Promise<Buffer> {
  const writer = new DocxWriter(doc, options);
  const children = [
    new Paragraph({ heading: HeadingLevel.TITLE, text: options.title }),
    ...writer.blocks(doc, {}),
  ];
  const [h1, h2, h3, h4, h5, h6] = headingSizes.map(headingStyle);

  return Packer.toBuffer(
    new DocxDocument({
      title: options.title,
      styles: {
        default: {
          document: {
            run: { font: BODY_FONT, size: halfPoints(16), color: colors.text },
            paragraph: {
              spacing: { after: 0, line: 360, lineRule: LineRuleType.AUTO },
            },
          },
          title: {
            run: { font: BODY_FONT, size: halfPoints(36), bold: true },
            paragraph: {
              spacing: {
                before: 0,
                after: twips(18),
                line: 300,
                lineRule: LineRuleType.AUTO,
              },
            },
          },
          heading1: h1,
          heading2: h2,
          heading3: h3,
          heading4: h4,
          heading5: h5,
          heading6: h6,
          hyperlink: {
            run: {
              color: colors.link,
              underline: { type: UnderlineType.NONE },
            },
          },
        },
        paragraphStyles: [codeStyle],
      },
      numbering: { config: writer.numbering },
      sections: [{ children }],
    })
  );
}

/**
 * Returns the attachment id in an image URL, for redirect and public URLs.
 *
 * @param src the image URL.
 * @returns the attachment id, or undefined if the URL is not an attachment.
 */
export function attachmentId(src: string | undefined): string | undefined {
  return src ? parseAttachmentIds(src, true)[0] : undefined;
}

type Block = Paragraph | Table;

/** The look of a shaded box, such as a notice or code block. */
interface BoxStyle {
  /** The background fill. */
  fill: string;
  /** The border color. */
  border: string;
  /** The text color. */
  text: string;
  /** The padding inside the box, in twips. */
  margins: { top: number; bottom: number; left: number; right: number };
}

/** Formatting inherited by the blocks inside a container. */
interface BlockContext {
  /** Left indent in twips. */
  indent?: number;
  /** Whether the blocks are in a blockquote. */
  quote?: boolean;
  /** Whether the blocks are in a table, where headings are not numbered. */
  inTable?: boolean;
  /** Paragraph alignment, as set on a table cell. */
  alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
  /** Text color, as in a notice or header cell. */
  color?: string;
}

/** The width of the text on a Letter page with 1 inch margins. */
const PAGE_WIDTH_PX = 624;
const TWIPS_PER_PX = 15;
/** The editor indents quotes by 1.5em. */
const QUOTE_INDENT_TWIPS = 360;
/** Each list level indents by about the 22px the editor uses. */
const LIST_INDENT_TWIPS = 360;
const BODY_FONT = "Arial";
const CODE_FONT = "Consolas";
const CODE_STYLE_ID = "Code";

/** Editor colors from the light theme, as solid hex without "#". */
const colors = {
  text: hex(theme.text),
  textSecondary: hex(theme.textSecondary),
  textTertiary: hex(theme.textTertiary),
  link: hex(theme.link),
  divider: hex(theme.divider),
  quote: hex(theme.quote),
  code: hex(theme.code),
  codeKeyword: hex(theme.codeKeyword),
  codeBackground: hex(theme.codeBackground),
  codeBorder: hex(theme.codeBorder),
  highlight: hex(theme.textHighlight),
  mentionBackground: hex(theme.mentionBackground),
  tableHeader: hex(mix(0.25, theme.divider, theme.background)),
};

/** Notice colors, flattened onto the page as the editor blends them. */
const noticeStyles: Record<string, BoxStyle> = {
  info: noticeStyle(theme.noticeInfoBackground, theme.noticeInfoText),
  success: noticeStyle(theme.noticeSuccessBackground, theme.noticeSuccessText),
  tip: noticeStyle(theme.noticeTipBackground, theme.noticeTipText),
  warning: noticeStyle(theme.noticeWarningBackground, theme.noticeWarningText),
};

/** Editor heading sizes in pixels, from h1 to h6. */
const headingSizes = [28, 22, 18, 16, 15, 15];

/** A one pixel border, in eighths of a point. */
const HAIRLINE = 6;

/** The editor pads code blocks by 0.75em and 1em of their 90% font size. */
const codeBox: BoxStyle = {
  fill: colors.codeBackground,
  border: colors.codeBorder,
  text: colors.code,
  margins: {
    top: twips(10.8),
    bottom: twips(10.8),
    left: twips(14.4),
    right: twips(14.4),
  },
};

const codeStyle = {
  id: CODE_STYLE_ID,
  name: "Code",
  basedOn: "Normal",
  run: { font: CODE_FONT, size: halfPoints(14.4), color: colors.code },
  paragraph: {
    spacing: { before: 0, after: 0, line: 336, lineRule: LineRuleType.AUTO },
  },
};

const headingLevels = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
];

/** Formats of nested ordered lists, as the editor styles `ol ol` and `ol ol ol`. */
const nestedListFormats = [
  LevelFormat.DECIMAL,
  LevelFormat.LOWER_LETTER,
  LevelFormat.LOWER_ROMAN,
];

const listFormats: Record<
  string,
  (typeof LevelFormat)[keyof typeof LevelFormat]
> = {
  number: LevelFormat.DECIMAL,
  "lower-alpha": LevelFormat.LOWER_LETTER,
  "upper-alpha": LevelFormat.UPPER_LETTER,
};

const alignments: Record<
  string,
  (typeof AlignmentType)[keyof typeof AlignmentType]
> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
};

const BULLET_REFERENCE = "bullet";
const bulletSymbols = ["•", "◦", "▪"];

class DocxWriter {
  /** Numbering definitions for the lists written so far. */
  public numbering: NumberingDefinition[] = [
    {
      reference: BULLET_REFERENCE,
      levels: Array.from({ length: 9 }, (_, level) => ({
        level,
        format: LevelFormat.BULLET,
        text: bulletSymbols[level % bulletSymbols.length],
        alignment: AlignmentType.LEFT,
        style: listIndent(level),
      })),
    },
  ];

  public constructor(doc: ProsemirrorNode, options: DocxOptions) {
    this.options = options;
    this.headingLabels =
      options.headingPrefix && options.headingPrefix !== HeadingPrefixStyle.None
        ? HeadingPrefixHelper.labels(
            HeadingPrefixHelper.collectHeadings(doc).map((h) => h.level),
            options.headingPrefix
          )
        : [];
  }

  /**
   * Converts the children of a node to blocks.
   *
   * @param node the parent node.
   * @param context formatting inherited from containers.
   * @returns the blocks.
   */
  public blocks(node: ProsemirrorNode, context: BlockContext): Block[] {
    const blocks: Block[] = [];
    node.forEach((child) => {
      for (const block of this.block(child, context)) {
        // Boxes get the editor's 0.5em margin; Word also merges touching tables.
        const previous = blocks[blocks.length - 1];
        if (previous && (previous instanceof Table || block instanceof Table)) {
          blocks.push(spacer());
        }
        blocks.push(block);
      }
    });
    return blocks;
  }

  private options: DocxOptions;

  private headingLabels: string[];

  private headingIndex = 0;

  private listInstance = 0;

  private block(node: ProsemirrorNode, context: BlockContext): Block[] {
    switch (node.type.name) {
      case "paragraph": {
        // Images sit centered on their own line in the editor.
        const imageOnly =
          node.childCount > 0 &&
          node.content.content.every((child) => child.type.name === "image");
        return [
          this.paragraph(
            {
              ...(imageOnly ? { alignment: AlignmentType.CENTER } : {}),
              children: this.inlines(node, context),
            },
            context
          ),
        ];
      }

      case "heading":
        return [this.paragraph(this.headingOptions(node, context), context)];

      case "blockquote":
        return this.blocks(node, {
          ...context,
          quote: true,
          indent: (context.indent ?? 0) + QUOTE_INDENT_TWIPS,
        });

      case "bullet_list":
      case "ordered_list":
      case "checkbox_list":
        return this.list(node, context, 0, 0);

      case "code_block":
      case "code_fence":
        return [
          this.box(
            node.textContent.split("\n").map(
              (line) =>
                new Paragraph({
                  style: CODE_STYLE_ID,
                  children: [new TextRun({ text: line })],
                })
            ),
            codeBox,
            context.indent
          ),
        ];

      case "math_block":
        return [
          this.paragraph(
            {
              alignment: AlignmentType.CENTER,
              children: [this.math(node.textContent)],
            },
            context
          ),
        ];

      case "container_notice": {
        const notice = noticeStyles[node.attrs.style] ?? noticeStyles.info;
        return [
          this.box(
            this.blocks(node, { inTable: context.inTable, color: notice.text }),
            notice,
            context.indent
          ),
        ];
      }

      case "container_toggle":
        return this.blocks(node, context);

      case "table":
        return [this.table(node)];

      case "hr":
        return [
          this.paragraph(
            {
              spacing: {
                after: twips(8),
                line: twips(8),
                lineRule: LineRuleType.EXACT,
              },
              border: {
                bottom: {
                  style: BorderStyle.SINGLE,
                  size: HAIRLINE,
                  color: colors.divider,
                  space: 0,
                },
              },
            },
            context
          ),
        ];

      case "attachment":
        return [
          this.paragraph(
            { children: [this.link(node.attrs.href, node.attrs.title)] },
            context
          ),
        ];

      case "embed":
        return [
          this.paragraph(
            { children: [this.link(node.attrs.href, node.attrs.href)] },
            context
          ),
        ];

      case "video":
        return [
          this.paragraph(
            {
              children: [
                this.link(node.attrs.src, node.attrs.title || node.attrs.src),
              ],
            },
            context
          ),
        ];

      default:
        Logger.warn("Unsupported node in Word export", {
          type: node.type.name,
        });
        return node.textContent
          ? [this.paragraph({ text: node.textContent }, context)]
          : [];
    }
  }

  private headingOptions(
    node: ProsemirrorNode,
    context: BlockContext
  ): IParagraphOptions {
    // Headings in tables are not numbered, matching HeadingPrefixHelper.
    const label = context.inTable
      ? undefined
      : this.headingLabels[this.headingIndex++];
    return {
      heading: headingLevels[node.attrs.level - 1] ?? HeadingLevel.HEADING_6,
      children: [
        ...(label ? [new TextRun(`${label} `)] : []),
        ...this.inlines(node, context),
      ],
    };
  }

  private list(
    node: ProsemirrorNode,
    context: BlockContext,
    level: number,
    orderedDepth: number
  ): Block[] {
    const isOrdered = node.type.name === "ordered_list";
    const reference = isOrdered
      ? this.orderedReference(
          node.attrs.listStyle,
          node.attrs.order,
          orderedDepth
        )
      : BULLET_REFERENCE;
    const instance = this.listInstance++;
    const blocks: Block[] = [];

    node.forEach((item) => {
      item.forEach((child, _offset, index) => {
        if (index === 0) {
          // The marker goes on the item's first line. A heading keeps its
          // style; any other block gets a marker line of its own above it.
          const isText =
            child.type.name === "paragraph" || child.type.name === "heading";
          // Completed checklist items are dimmed in the editor.
          const textContext = item.attrs.checked
            ? { ...context, color: colors.textTertiary }
            : context;
          const options: IParagraphOptions =
            child.type.name === "heading"
              ? this.headingOptions(child, textContext)
              : {
                  children: isText ? this.inlines(child, textContext) : [],
                };
          blocks.push(
            node.type.name === "checkbox_list"
              ? this.paragraph(
                  {
                    ...options,
                    indent: {
                      left: LIST_INDENT_TWIPS * (level + 1),
                      hanging: LIST_INDENT_TWIPS,
                    },
                    children: [
                      new CheckBox({
                        checked: !!item.attrs.checked,
                        checkedState: { value: "2611" },
                        uncheckedState: { value: "2610" },
                      }),
                      new TextRun(" "),
                      ...(options.children ?? []),
                    ],
                  },
                  context
                )
              : this.paragraph(
                  { ...options, numbering: { reference, level, instance } },
                  context
                )
          );
          if (isText) {
            return;
          }
        }

        if (
          ["bullet_list", "ordered_list", "checkbox_list"].includes(
            child.type.name
          )
        ) {
          blocks.push(
            ...this.list(
              child,
              context,
              level + 1,
              orderedDepth + (isOrdered ? 1 : 0)
            )
          );
          return;
        }
        blocks.push(
          ...this.block(child, {
            ...context,
            indent: (context.indent ?? 0) + LIST_INDENT_TWIPS * (level + 1),
          })
        );
      });
    });

    return blocks;
  }

  private orderedReference(
    listStyle: string,
    start: number,
    depth: number
  ): string {
    const format =
      listStyle === "number" || !listFormats[listStyle]
        ? nestedListFormats[Math.min(depth, nestedListFormats.length - 1)]
        : listFormats[listStyle];
    const reference = `ordered-${format}-${start}`;
    if (!this.numbering.some((n) => n.reference === reference)) {
      this.numbering.push({
        reference,
        levels: Array.from({ length: 9 }, (_, level) => ({
          level,
          format,
          text: `%${level + 1}.`,
          start,
          alignment: AlignmentType.LEFT,
          style: listIndent(level),
        })),
      });
    }
    return reference;
  }

  private table(node: ProsemirrorNode): Table {
    // The first row sets the column grid, as in the editor.
    const widths: (number | undefined)[] = [];
    node.firstChild?.forEach((cell) => {
      for (let i = 0; i < (cell.attrs.colspan ?? 1); i++) {
        widths.push(cell.attrs.colwidth?.[i]);
      }
    });
    const columnWidths = fitWidths(widths);

    const rows: TableRow[] = [];
    // Rows still covered by a rowspan from an earlier row, per column.
    const covered: number[] = [];
    node.forEach((row) => {
      const cells: TableCell[] = [];
      let column = 0;
      let isHeader = row.childCount > 0;

      row.forEach((cell) => {
        const header = cell.type.name === "th";
        const colspan: number = cell.attrs.colspan ?? 1;
        const rowspan: number = cell.attrs.rowspan ?? 1;
        while ((covered[column] ?? 0) > 0) {
          column++;
        }
        const width = columnWidths
          .slice(column, column + colspan)
          .reduce((sum, w) => sum + w, 0);
        for (let i = column; i < column + colspan; i++) {
          covered[i] = rowspan;
        }
        isHeader = isHeader && header;
        column += colspan;

        cells.push(
          new TableCell({
            width: width ? { size: width, type: WidthType.DXA } : undefined,
            columnSpan: colspan > 1 ? colspan : undefined,
            rowSpan: cell.attrs.rowspan > 1 ? cell.attrs.rowspan : undefined,
            margins: {
              top: twips(4),
              bottom: twips(4),
              left: twips(8),
              right: twips(8),
            },
            shading: header
              ? {
                  type: ShadingType.CLEAR,
                  fill: colors.tableHeader,
                  color: "auto",
                }
              : undefined,
            children: this.cellBlocks(
              this.blocks(cell, {
                inTable: true,
                color: header ? colors.textSecondary : undefined,
                alignment: alignments[cell.attrs.alignment],
              })
            ),
          })
        );
      });

      for (let i = 0; i < covered.length; i++) {
        covered[i] = Math.max(0, (covered[i] ?? 0) - 1);
      }
      rows.push(new TableRow({ tableHeader: isHeader, children: cells }));
    });

    const border = {
      style: BorderStyle.SINGLE,
      size: HAIRLINE,
      color: colors.divider,
    };
    return new Table({
      rows,
      columnWidths,
      layout: TableLayoutType.FIXED,
      borders: {
        top: border,
        bottom: border,
        left: border,
        right: border,
        insideHorizontal: border,
        insideVertical: border,
      },
      width: {
        size: columnWidths.reduce((sum, width) => sum + width, 0),
        type: WidthType.DXA,
      },
    });
  }

  private box(children: Block[], style: BoxStyle, indent = 0): Table {
    const border = {
      style: BorderStyle.SINGLE,
      size: HAIRLINE,
      color: style.border,
    };
    const width = PAGE_WIDTH_PX * TWIPS_PER_PX - indent;
    return new Table({
      indent: indent ? { size: indent, type: WidthType.DXA } : undefined,
      columnWidths: [width],
      layout: TableLayoutType.FIXED,
      width: { size: width, type: WidthType.DXA },
      borders: {
        top: border,
        bottom: border,
        left: border,
        right: border,
        insideHorizontal: border,
        insideVertical: border,
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: width, type: WidthType.DXA },
              shading: {
                type: ShadingType.CLEAR,
                fill: style.fill,
                color: "auto",
              },
              margins: style.margins,
              children: this.cellBlocks(children),
            }),
          ],
        }),
      ],
    });
  }

  /** A table cell must end with a paragraph to be valid. */
  private cellBlocks(blocks: Block[]): Block[] {
    const last = blocks[blocks.length - 1];
    return last instanceof Paragraph ? blocks : [...blocks, new Paragraph({})];
  }

  private paragraph(
    options: IParagraphOptions,
    context: BlockContext
  ): Paragraph {
    const border = context.quote
      ? {
          left: {
            style: BorderStyle.SINGLE,
            size: 12,
            color: colors.quote,
            space: 16,
          },
        }
      : undefined;
    return new Paragraph({
      alignment: context.alignment,
      border,
      ...options,
      indent:
        options.indent ??
        (context.indent ? { left: context.indent } : undefined),
    });
  }

  private inlines(
    node: ProsemirrorNode,
    context: BlockContext
  ): ParagraphChild[] {
    const children: ParagraphChild[] = [];
    node.forEach((child) => {
      children.push(...this.inline(child, context));
    });
    return children;
  }

  private inline(
    node: ProsemirrorNode,
    context: BlockContext
  ): ParagraphChild[] {
    switch (node.type.name) {
      case "text":
        return [this.text(node.text ?? "", node.marks, context)];

      case "br":
        return [new TextRun({ break: 1 })];

      case "math_inline":
        return [this.math(node.textContent)];

      case "image":
        return [this.image(node)];

      case "mention": {
        const label = leafText(node);
        const href =
          node.attrs.type === MentionType.Document
            ? `/doc/${node.attrs.modelId}${
                node.attrs.anchorId ? `#${node.attrs.anchorId}` : ""
              }`
            : node.attrs.type === MentionType.Collection
              ? `/collection/${node.attrs.modelId}`
              : node.attrs.type === MentionType.User ||
                  node.attrs.type === MentionType.Date
                ? undefined
                : node.attrs.href;
        // Mentions are shaded pills in the text color, not link colored.
        const run: IRunOptions = {
          text: label,
          size: halfPoints(14.4),
          color: colors.text,
          shading: {
            type: ShadingType.CLEAR,
            fill: colors.mentionBackground,
            color: "auto",
          },
        };
        const url = href ? this.resolveUrl(href) : undefined;
        return [
          url
            ? new ExternalHyperlink({
                link: url,
                children: [new TextRun(run)],
              })
            : new TextRun(run),
        ];
      }

      case "emoji":
        return [this.text(leafText(node), node.marks, context)];

      default:
        Logger.warn("Unsupported node in Word export", {
          type: node.type.name,
        });
        return [this.text(leafText(node), node.marks, context)];
    }
  }

  private text(
    text: string,
    marks: readonly Mark[],
    context: BlockContext
  ): ParagraphChild {
    let href: string | undefined;
    let run: IRunOptions = { text, color: context.color };

    for (const mark of marks) {
      switch (mark.type.name) {
        case "strong":
          run = { ...run, bold: true };
          break;
        case "em":
          run = { ...run, italics: true };
          break;
        case "underline":
          run = { ...run, underline: {} };
          break;
        case "strikethrough":
          run = { ...run, strike: true };
          break;
        case "code_inline":
          run = {
            ...run,
            font: CODE_FONT,
            size: halfPoints(14.4),
            color: colors.codeKeyword,
            shading: {
              type: ShadingType.CLEAR,
              fill: colors.codeBackground,
              color: "auto",
            },
            border: {
              style: BorderStyle.SINGLE,
              size: HAIRLINE,
              color: colors.codeBorder,
              space: 0,
            },
          };
          break;
        case "highlight":
          run = {
            ...run,
            shading: {
              type: ShadingType.CLEAR,
              fill:
                hexColor(mark.attrs.color, highlightPresets) ??
                colors.highlight,
              color: "auto",
            },
          };
          break;
        case "text_color":
          run = {
            ...run,
            color: hexColor(mark.attrs.color, textColorPresets) ?? run.color,
          };
          break;
        case "link":
          href = mark.attrs.href;
          break;
        // Comments and placeholders have no meaning outside the editor.
        case "comment":
        case "placeholder":
          break;
        default:
          Logger.warn("Unsupported mark in Word export", {
            type: mark.type.name,
          });
      }
    }

    const url = href ? this.resolveUrl(href) : undefined;
    if (!url) {
      return new TextRun(run);
    }

    // Links in a notice are underlined in the notice text color.
    return new ExternalHyperlink({
      link: url,
      children: [
        new TextRun(
          context.color
            ? { ...run, underline: {} }
            : { ...run, style: "Hyperlink" }
        ),
      ],
    });
  }

  private link(href: string | undefined, text: string): ParagraphChild {
    const url = href ? this.resolveUrl(href) : undefined;
    return url
      ? new ExternalHyperlink({
          link: url,
          children: [new TextRun({ text: text || url, style: "Hyperlink" })],
        })
      : new TextRun(text);
  }

  private image(node: ProsemirrorNode): ParagraphChild {
    const id = attachmentId(node.attrs.src);
    const image = id ? this.options.images.get(id) : undefined;
    if (!image) {
      return this.link(node.attrs.src, node.attrs.alt || node.attrs.src);
    }

    // Size from the node first, keeping the image's aspect ratio when only the
    // width is set, then scale down to fit the page.
    const width: number = node.attrs.width || image.width;
    const height: number =
      node.attrs.height ||
      (node.attrs.width
        ? Math.round((node.attrs.width * image.height) / image.width)
        : image.height);
    const scale = Math.min(1, PAGE_WIDTH_PX / width);

    // A link on an image is stored in its attrs, not as a mark.
    const marks: NodeAttrMark[] = node.attrs.marks ?? [];
    const href = marks.find((mark) => mark.type === "link")?.attrs?.href;
    const url = typeof href === "string" ? this.resolveUrl(href) : undefined;
    const run = new ImageRun({
      type: image.type,
      data: image.data,
      transformation: {
        width: Math.round(width * scale),
        height: Math.round(height * scale),
      },
      altText: node.attrs.alt
        ? {
            name: node.attrs.alt,
            description: node.attrs.alt,
            title: node.attrs.alt,
          }
        : undefined,
    });
    return url ? new ExternalHyperlink({ link: url, children: [run] }) : run;
  }

  private math(latex: string): ParagraphChild {
    try {
      return new DocxMath({ children: latexToMath(latex) });
    } catch {
      return new TextRun({ text: latex, font: CODE_FONT });
    }
  }

  private resolveUrl(href: string): string | undefined {
    // Links to a heading in the same document have no target outside it.
    if (href.startsWith("#")) {
      return undefined;
    }
    try {
      const url = new URL(href, this.options.baseUrl);
      return ["http:", "https:", "mailto:"].includes(url.protocol)
        ? url.toString()
        : undefined;
    } catch {
      return undefined;
    }
  }
}

/** A heading with the editor's size, weight and 1em / 0.25em margins. */
function headingStyle(px: number) {
  return {
    run: { font: BODY_FONT, size: halfPoints(px), bold: true },
    paragraph: {
      spacing: { before: twips(px), after: twips(px * 0.25) },
      keepNext: true,
    },
  };
}

/** A notice's colors, blending its base color onto the page as the editor does. */
function noticeStyle(base: string, text: string): BoxStyle {
  return {
    fill: hex(mix(0.08, base, theme.background)),
    border: hex(mix(0.3, base, theme.background)),
    text: hex(text),
    margins: {
      top: twips(8),
      bottom: twips(8),
      left: twips(8),
      right: twips(10),
    },
  };
}

/** An empty line the height of the editor's 0.5em block margin. */
function spacer(): Paragraph {
  return new Paragraph({
    spacing: { line: twips(8), lineRule: LineRuleType.EXACT },
  });
}

/** Converts CSS pixels to Word half-points. */
function halfPoints(px: number): number {
  return Math.round(px * 1.5);
}

/** Converts CSS pixels to twips. */
function twips(px: number): number {
  return Math.round(px * TWIPS_PER_PX);
}

/** Converts a CSS color to the hex Word expects, without "#". */
function hex(color: string): string {
  const { red, green, blue } = parseToRgb(color);
  return [red, green, blue]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function listIndent(level: number) {
  return {
    paragraph: {
      indent: {
        left: LIST_INDENT_TWIPS * (level + 1),
        hanging: LIST_INDENT_TWIPS,
      },
    },
  };
}

/** Column widths in twips, filling missing widths and fitting the page. */
function fitWidths(widths: (number | undefined)[]): number[] {
  const known = widths.filter((width): width is number => !!width);
  const knownTotal = known.reduce((sum, width) => sum + width, 0);
  const missing = widths.length - known.length;
  const fill = missing
    ? Math.max(48, (PAGE_WIDTH_PX - knownTotal) / missing)
    : 0;
  const pixels = widths.map((width) => width || fill);
  const total = pixels.reduce((sum, width) => sum + width, 0);
  const scale = total > PAGE_WIDTH_PX ? PAGE_WIDTH_PX / total : 1;
  return pixels.map((width) => Math.round(width * scale * TWIPS_PER_PX));
}

function leafText(node: ProsemirrorNode): string {
  return node.type.spec.leafText?.(node) ?? node.textContent;
}

function hexColor(
  color: string | null | undefined,
  presets: ThemedPresetColor[]
): string | undefined {
  const preset = color ? findPreset(presets, color) : undefined;
  if (preset) {
    return hex(preset.light);
  }
  if (!color || !validateColorHex(color) || color.length !== 7) {
    return undefined;
  }
  return color.slice(1).toUpperCase();
}
