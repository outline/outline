import type { NodeSpec } from "prosemirror-model";
import { PlaceholderPlugin } from "../plugins/PlaceholderPlugin";
import Node from "./Node";

/**
 * Options for the Doc node.
 */
type DocOptions = {
  /** Placeholder text shown when the document is empty. */
  placeholder: string;
};

export default class Doc extends Node<DocOptions> {
  get name() {
    return "doc";
  }

  get schema(): NodeSpec {
    return {
      content: "block+",
    };
  }

  get plugins() {
    return [
      new PlaceholderPlugin(({ doc }) => {
        const node = doc.firstChild;
        if (
          doc.childCount !== 1 ||
          node?.type.name !== "paragraph" ||
          node.childCount !== 0
        ) {
          return [];
        }

        return [
          PlaceholderPlugin.decoration(node, 0, this.options.placeholder),
        ];
      }),
    ];
  }
}
