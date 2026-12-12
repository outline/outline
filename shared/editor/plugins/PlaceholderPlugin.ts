import type { Node } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

/** Caches placeholders until the document or selection changes. */
export class PlaceholderPlugin extends Plugin<DecorationSet> {
  /**
   * Creates a placeholder that spans a block.
   *
   * @param node the block to decorate.
   * @param pos the position before the block.
   * @param text the placeholder text.
   * @returns the node decoration.
   */
  static decoration(node: Node, pos: number, text: string): Decoration {
    return Decoration.node(pos, pos + node.nodeSize, {
      class: "placeholder",
      "data-empty-text": text,
    });
  }

  /**
   * Creates a plugin for a specific set of placeholder candidates.
   *
   * @param getPlaceholders the function that finds and decorates matching blocks.
   */
  constructor(getPlaceholders: (state: EditorState) => Decoration[]) {
    const build = (state: EditorState) =>
      DecorationSet.create(state.doc, getPlaceholders(state));

    super({
      state: {
        init: (_, state) => build(state),
        apply: (tr, previous, _oldState, state) =>
          tr.docChanged || tr.selectionSet ? build(state) : previous,
      },
      props: {
        decorations(state) {
          return this.getState(state);
        },
      },
    });
  }
}
