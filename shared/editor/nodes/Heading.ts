import copy from "copy-to-clipboard";
import { t } from "i18next";
import type Token from "markdown-it/lib/token.mjs";
import { textblockTypeInputRule } from "prosemirror-inputrules";
import type {
  Node as ProsemirrorNode,
  NodeSpec,
  NodeType,
  Schema,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { Plugin } from "prosemirror-state";
import type { Primitive } from "utility-types";
import { removeUrlFragment, removeUrlPathSuffix } from "../../utils/urls";
import backspaceToParagraph from "../commands/backspaceToParagraph";
import toggleBlockType from "../commands/toggleBlockType";
import { getEventTargetElement } from "../lib/eventTarget";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import Node from "./Node";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";

export enum HeadingLevel {
  One = 1,
  Two,
  Three,
  Four,
}

/** Levels the editor offers. */
const editorLevels = [
  HeadingLevel.One,
  HeadingLevel.Two,
  HeadingLevel.Three,
  HeadingLevel.Four,
];

/** Levels a document may hold – Markdown can also import an h5 or an h6. */
const documentLevels = [...editorLevels, 5, 6];

/**
 * Restricts a heading level to one that can be rendered as a tag.
 *
 * @param value the level to restrict.
 * @returns a level a document may hold.
 */
const toLevel = (value: unknown): number =>
  documentLevels.includes(value as HeadingLevel)
    ? (value as number)
    : HeadingLevel.One;

/**
 * Options for the Heading node.
 */
type HeadingOptions = {
  /** Heading levels (1-based) that are enabled in this editor. */
  levels: number[];
  /** Offset added to the rendered heading level (e.g. 1 renders an `h2` for level 1). */
  offset?: number;
};

export default class Heading extends Node<HeadingOptions> {
  get name() {
    return "heading";
  }

  get defaultOptions(): Partial<HeadingOptions> {
    return {
      levels: editorLevels,
    };
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        level: {
          default: 1,
          validate: "number",
        },
        collapsed: {
          default: undefined,
        },
      },
      content: "inline*",
      group: "block",
      defining: true,
      draggable: false,
      parseDOM: this.options.levels.map((level: number) => ({
        tag: `h${level}`,
        attrs: { level },
      })),
      toDOM: (node) => [
        // A level outside of the range produces an invalid tag name, which
        // would stop the document rendering.
        `h${toLevel(node.attrs.level) + (this.options.offset || 0)}`,
        {
          dir: "auto",
          class: "heading-content",
        },
        0,
      ],
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.write(state.repeat("#", toLevel(node.attrs.level)) + " ");
    state.renderInline(node);
    state.closeBlock(node);
  }

  parseMarkdown() {
    return {
      block: "heading",
      getAttrs: (token: Token) => ({
        level: +token.tag.slice(1),
      }),
    };
  }

  commands({ type, schema }: { type: NodeType; schema: Schema }) {
    return (attrs: Record<string, Primitive>) =>
      toggleBlockType(type, schema.nodes.paragraph, attrs);
  }

  private handleCopyLink = (event: MouseEvent) => {
    const anchor = getEventTargetElement(event)
      ?.closest(`.${EditorStyleHelper.headingCopyLink}`)
      ?.closest(`.${EditorStyleHelper.headingPositionAnchor}`);
    if (!anchor) {
      return false;
    }

    // Keep the focus and selection where they are.
    event.preventDefault();

    // the existing url might contain a hash already, lets make sure to remove
    // that rather than appending another one, along with any /edit suffix.
    const normalizedUrl = removeUrlPathSuffix(
      removeUrlFragment(window.location.href),
      "/edit"
    );
    try {
      copy(`${normalizedUrl}#${anchor.id}`);
      this.editor.props.onNotice?.(t("Link copied to clipboard"));
    } catch (_err) {
      // Some browser contexts disable the prompt() fallback used by
      // copy-to-clipboard, causing it to throw – surface it rather than crash.
      this.editor.props.onNotice?.(
        t("Sorry, the link could not be copied"),
        "error"
      );
    }
    return true;
  };

  keys({ type, schema }: { type: NodeType; schema: Schema }) {
    const options = this.options.levels.reduce(
      (items: Record<string, Command>, level: number) => ({
        ...items,
        [`Shift-Ctrl-${level}`]: toggleBlockType(type, schema.nodes.paragraph, {
          level,
        }),
      }),
      {}
    );

    return {
      ...options,
      Backspace: backspaceToParagraph(type),
    };
  }

  get plugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mousedown: (_view, event) => this.handleCopyLink(event),
          },
        },
      }),
    ];
  }

  inputRules({ type }: { type: NodeType }) {
    return this.options.levels.map((level: number) =>
      textblockTypeInputRule(new RegExp(`^(#{1,${level}})\\s$`), type, () => ({
        level,
      }))
    );
  }
}
