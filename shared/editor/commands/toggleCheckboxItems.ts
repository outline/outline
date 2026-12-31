import type { Node, NodeType } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import {
  findParentNode,
  findParentNodeClosestToPos,
} from "../queries/findParentNode";

/**
 * A prosemirror command to toggle the checkboxs at the current selection.
 * When multiple checkbox items are selected, toggles all of them: if any are
 * checked, all become unchecked; otherwise all become checked.
 *
 * @param type The checkbox item node type.
 * @returns A prosemirror command.
 */
export function toggleCheckboxItems(type: NodeType): Command {
  return (state, dispatch) => {
    const { empty, ranges } = state.selection;

    // If selection spans multiple nodes, find all checkbox items in range
    if (!empty) {
      const checkboxes = new Map<number, Node>();

      for (const { $from, $to } of ranges) {
        state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
          if (!node.isTextblock && !node.isLeaf) {
            return true;
          }

          // Only the closest item owns this content, not the items it is nested in
          const item = findParentNodeClosestToPos(
            state.doc.resolve(pos),
            (parent) => parent.type === type
          );
          if (item) {
            checkboxes.set(item.pos, item.node);
          }
          return false;
        });
      }

      if (checkboxes.size === 0) {
        return false;
      }

      // If any are checked, uncheck all; otherwise check all
      const anyChecked = [...checkboxes.values()].some(
        (node) => node.attrs.checked
      );

      if (dispatch) {
        const { tr } = state;
        checkboxes.forEach((node, pos) => {
          tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            checked: !anyChecked,
          });
        });
        dispatch(tr);
      }
      return true;
    }

    // Single cursor: toggle the parent checkbox item
    const listItem = findParentNode((node) => node.type === type)(
      state.selection
    );

    if (!listItem) {
      return false;
    }

    dispatch?.(
      state.tr.setNodeMarkup(listItem.pos, undefined, {
        checked: !listItem.node.attrs.checked,
      })
    );
    return true;
  };
}
