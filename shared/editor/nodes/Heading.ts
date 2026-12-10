import type Token from "markdown-it/lib/token.mjs";
import { textblockTypeInputRule } from "prosemirror-inputrules";
import type {
  Node as ProsemirrorNode,
  NodeSpec,
  NodeType,
  Schema,
} from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { Primitive } from "utility-types";
import { isSafari } from "../../utils/browser";
import backspaceToParagraph from "../commands/backspaceToParagraph";
import toggleBlockType from "../commands/toggleBlockType";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import Node from "./Node";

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
      ArrowLeft: ((state, dispatch) => {
        if (!isSafari) {
          return false;
        }

        const { $from, empty } = state.selection;
        if (!empty || $from.parent.type !== type) {
          return false;
        }

        const end = $from.end();
        if ($from.pos !== end || !$from.parent.lastChild?.isText) {
          return false;
        }

        if (dispatch) {
          dispatch(
            state.tr
              .setSelection(TextSelection.create(state.doc, end - 1))
              .scrollIntoView()
          );
        }
        return true;
      }) as Command,
      // Cmd+Left in Firefox lands the DOM caret inside the heading-anchor
      // widget (contentEditable=false, ignoreSelection: true), so Prosemirror
      // does not update its model. Subsequent commands like Enter then operate
      // on the stale position. Move the model selection explicitly to keep it
      // in sync with the visual caret. Note this is Cmd rather than Mod, as
      // Ctrl+Left moves by word on other platforms.
      "Cmd-ArrowLeft": ((state, dispatch) => {
        const { $from, empty } = state.selection;
        if (!empty || $from.parent.type !== type) {
          return false;
        }
        const start = $from.start();
        if ($from.pos === start) {
          return false;
        }
        if (dispatch) {
          dispatch(
            state.tr
              .setSelection(TextSelection.create(state.doc, start))
              .scrollIntoView()
          );
        }
        return true;
      }) as Command,
    };
  }

  get plugins() {
    const createWidgetDecorations = (doc: ProsemirrorNode): Decoration[] => {
      const decorations: Decoration[] = [];

      doc.descendants((node, pos) => {
        if (node.type.name === "heading") {
          // Creates a "space" for the caret to move to before the widget.
          // Without this it is very hard to place the caret at the beginning
          // of the heading when it begins with an atom element.
          if (node.firstChild?.isAtom === false) {
            decorations.push(
              Decoration.widget(pos + 1, () => document.createElement("span"), {
                side: -1,
                ignoreSelection: true,
                relaxedSide: true,
                key: "span",
              })
            );
          }
        }
      });

      return decorations;
    };

    const widgetsPlugin: Plugin = new Plugin({
      state: {
        init(_, { doc }) {
          return DecorationSet.create(doc, createWidgetDecorations(doc));
        },
        apply(tr, oldDecoSet) {
          if (tr.docChanged) {
            return DecorationSet.create(
              tr.doc,
              createWidgetDecorations(tr.doc)
            );
          }
          return oldDecoSet.map(tr.mapping, tr.doc);
        },
      },
      props: {
        decorations(state) {
          return this.getState(state);
        },
      },
    });

    return [widgetsPlugin];
  }

  inputRules({ type }: { type: NodeType }) {
    return this.options.levels.map((level: number) =>
      textblockTypeInputRule(new RegExp(`^(#{1,${level}})\\s$`), type, () => ({
        level,
      }))
    );
  }
}
