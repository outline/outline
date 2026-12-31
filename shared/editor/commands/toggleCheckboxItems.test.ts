import type { Node } from "prosemirror-model";
import { TextSelection } from "prosemirror-state";
import { createEditorState, doc, p, schema } from "@shared/test/editor";
import { toggleCheckboxItems } from "./toggleCheckboxItems";

const { checkbox_list, checkbox_item } = schema.nodes;

/**
 * Creates a checkbox item with the given text and nested checkbox items.
 */
function item(text: string, nested: Node[] = [], checked = false) {
  return checkbox_item.create(
    { checked },
    nested.length ? [p(text), checkbox_list.create(null, nested)] : [p(text)]
  );
}

/**
 * Runs the command with a selection from the middle of one item's text to the
 * middle of another's, and returns the text of the items that are checked.
 */
function toggle(items: Node[], fromText: string, toText = fromText) {
  let state = createEditorState(doc([checkbox_list.create(null, items)]));
  const positions: Record<string, number> = {};
  state.doc.descendants((node, pos) => {
    if (node.text) {
      positions[node.text] = pos;
    }
  });
  state = state.apply(
    state.tr.setSelection(
      TextSelection.create(
        state.doc,
        positions[fromText] + 1,
        positions[toText] + 2
      )
    )
  );
  toggleCheckboxItems(checkbox_item)(state, (tr) => {
    state = state.apply(tr);
  });

  const checked: string[] = [];
  state.doc.descendants((node) => {
    if (node.type === checkbox_item && node.attrs.checked) {
      checked.push(node.child(0).textContent);
    }
  });
  return checked;
}

describe("toggleCheckboxItems", () => {
  it("toggles every item in the selection, including nested items", () => {
    const items = (checked = false) => [
      item("parent", [item("child", [item("grandchild")], checked)]),
      item("sibling"),
    ];

    expect(toggle(items(), "parent", "grandchild")).toEqual([
      "parent",
      "child",
      "grandchild",
    ]);

    // Any checked item in the selection unchecks all of them.
    expect(toggle(items(true), "parent", "grandchild")).toEqual([]);
  });

  it("does not toggle items whose own content is outside the selection", () => {
    const items = [
      item("parent", [item("first"), item("second"), item("third")]),
    ];

    expect(toggle(items, "parent")).toEqual(["parent"]);
    expect(toggle(items, "first", "second")).toEqual(["first", "second"]);
  });
});
