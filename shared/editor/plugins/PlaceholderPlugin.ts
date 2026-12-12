import type { Node } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";

interface Candidate {
  node: Node;

  /** Position before the candidate block. */
  pos: number;
  parent: Node;

  /** End of the parent's content. */
  parentEnd: number;

  /** Index of the block in its parent. */
  index: number;
  state: EditorState;
}

interface Config {
  scope: "document" | "selection" | "toggle";

  /** The first matching condition supplies the placeholder text. */
  placeholders: {
    condition: (candidate: Candidate) => boolean;
    text: string;
  }[];
}

/** Caches placeholders until the document or selection changes. */
export class PlaceholderPlugin extends Plugin<DecorationSet> {
  /**
   * Creates a plugin that evaluates placeholder rules within a scope.
   *
   * @param config the candidate scope and ordered placeholder rules.
   */
  constructor(config: Config) {
    super({
      state: {
        init: (_, state) => createDecorations(state, config),
        apply: (tr, previous, _oldState, state) =>
          tr.docChanged || tr.selectionSet
            ? createDecorations(state, config)
            : previous,
      },
      props: {
        decorations(state) {
          return this.getState(state);
        },
      },
    });
  }
}

function createDecorations(
  state: EditorState,
  { scope, placeholders }: Config
) {
  const { doc, selection } = state;
  const decorations: Decoration[] = [];

  const add = (
    node: Node,
    pos: number,
    index: number,
    parent = doc,
    parentEnd = doc.content.size
  ) => {
    // Only empty blocks and a single character can match a placeholder.
    if (node.content.size > 1) {
      return;
    }

    const candidate = { node, pos, index, parent, parentEnd, state };
    const match = placeholders.find(({ condition }) => condition(candidate));
    if (match) {
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          class: "placeholder",
          "data-empty-text": match.text,
        })
      );
    }
  };

  switch (scope) {
    case "document": {
      if (doc.childCount === 1 && doc.firstChild?.type.name === "paragraph") {
        add(doc.firstChild, 0, 0);
      }
      break;
    }
    case "selection": {
      const { $from } = selection;
      if (
        $from.depth === 1 &&
        $from.parent.type.name === "paragraph" &&
        $from.parentOffset === $from.parent.content.size
      ) {
        add($from.parent, $from.before(), $from.index(0));
      }
      break;
    }
    case "toggle": {
      doc.descendants((toggle, pos) => {
        if (toggle.type.name !== "container_toggle") {
          return !toggle.isTextblock;
        }

        // Child offsets avoid scanning preceding blocks to resolve each position.
        const start = pos + 1;
        const end = start + toggle.content.size;
        toggle.forEach((node, offset, index) => {
          if (node.type.name === "paragraph" || node.type.name === "heading") {
            add(node, start + offset, index, toggle, end);
          }
        });
        return true;
      });
      break;
    }
  }

  return DecorationSet.create(doc, decorations);
}
