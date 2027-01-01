import type { NodeRange, NodeType } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
import { Selection } from "prosemirror-state";
import { isNodeActive } from "./isNodeActive";

/**
 * Finds the selected blocks inside the closest node of the given type.
 *
 * @param type The wrapping node type.
 * @param selection The current selection.
 * @returns The range of blocks directly inside the wrapping node, or null if the selection is not within one.
 */
export function findWrappedRange(
  type: NodeType,
  selection: Selection
): NodeRange | null {
  const { $from, $to, empty } = selection;
  const isWrapper = (node: { type: NodeType }) => node.type === type;
  const range = $from.blockRange($to, isWrapper);

  if (
    range ||
    empty ||
    !$from.parent.isTextblock ||
    $from.parentOffset < $from.parent.content.size
  ) {
    return range;
  }

  // Nothing is highlighted in the first block when the selection starts at its end.
  const next = Selection.findFrom($from.doc.resolve($from.after()), 1);
  return next && next.from <= $to.pos
    ? next.$from.blockRange($to, isWrapper)
    : null;
}

/**
 * Checks if the selected blocks are wrapped in a node of the given type.
 *
 * @param type The wrapping node type to check.
 * @returns A function that checks if the wrapping node is active in the current selection or not.
 */
export const isWrapActive =
  (type: NodeType) =>
  (state: EditorState): boolean =>
    isNodeActive(type)(state) ||
    findWrappedRange(type, state.selection) !== null;
