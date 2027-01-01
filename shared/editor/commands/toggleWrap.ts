import { lift } from "prosemirror-commands";
import type { NodeType } from "prosemirror-model";
import { NodeRange } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { findWrapping, liftTarget } from "prosemirror-transform";
import type { Primitive } from "utility-types";
import { isNodeActive } from "../queries/isNodeActive";
import { findWrappedRange } from "../queries/isWrapActive";

/**
 * Wraps the selected blocks in a node of the given type, or lifts them out of
 * the closest one that they are already in.
 *
 * @param type The wrapping node type.
 * @param attrs The attributes for a new wrapping node.
 * @returns A prosemirror command.
 */
export default function toggleWrap(
  type: NodeType,
  attrs?: Record<string, Primitive>
): Command {
  return (state, dispatch) => {
    const { selection, schema, tr } = state;
    const wrapped = findWrappedRange(type, selection);

    if (wrapped) {
      const target = liftTarget(wrapped);
      if (target === null) {
        return false;
      }
      dispatch?.(tr.lift(wrapped, target).scrollIntoView());
      return true;
    }

    if (isNodeActive(type)(state)) {
      return lift(state, dispatch);
    }

    let range = selection.$from.blockRange(selection.$to);

    // The title of a toggle block cannot be wrapped, so wrap the whole block.
    if (
      range?.parent.type === schema.nodes.container_toggle &&
      range.startIndex === 0
    ) {
      range = new NodeRange(range.$from, range.$to, range.depth - 1);
    }

    const wrapping = range && findWrapping(range, type, attrs);
    if (!range || !wrapping) {
      return false;
    }
    dispatch?.(tr.wrap(range, wrapping).scrollIntoView());
    return true;
  };
}
