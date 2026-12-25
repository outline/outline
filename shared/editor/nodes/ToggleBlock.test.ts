import type { Node as ProsemirrorNode } from "prosemirror-model";
import {
  createEditorStateWithSelection,
  heading,
  p,
  schema,
} from "../../test/editor";
import ToggleBlock from "./ToggleBlock";

const { nodes } = schema;

const toggle = (...content: ProsemirrorNode[]) =>
  nodes.container_toggle.create({ id: "existing" }, content);

/**
 * Runs the toggle command with the cursor in the first block of a document and
 * returns the resulting top-level nodes as strings.
 */
function toggleFirstBlock(...content: ProsemirrorNode[]) {
  let state = createEditorStateWithSelection(
    nodes.doc.create(null, content),
    1
  );
  const command = new ToggleBlock().commands({
    type: nodes.container_toggle,
    schema,
  })();
  command(state, (tr) => {
    state = state.apply(tr);
  });
  return state.doc.children.map(String);
}

describe("ToggleBlock command on a heading", () => {
  it.each([
    ["the same level", 2, 2],
    ["a higher level", 3, 2],
  ] as const)(
    "ends before a toggle heading of %s",
    (_name, level, nextLevel) => {
      expect(
        toggleFirstBlock(
          heading("A", level),
          p("a"),
          toggle(heading("B", nextLevel), p("b")),
          p("after")
        )
      ).toEqual([
        'container_toggle(heading("A"), paragraph("a"))',
        'container_toggle(heading("B"), paragraph("b"))',
        'paragraph("after")',
      ]);
    }
  );

  it("ends before a plain heading of the same level", () => {
    expect(
      toggleFirstBlock(heading("A", 2), p("a"), heading("B", 2), p("b"))
    ).toEqual([
      'container_toggle(heading("A"), paragraph("a"))',
      'heading("B")',
      'paragraph("b")',
    ]);
  });

  it("ends before a toggle heading that follows directly", () => {
    expect(
      toggleFirstBlock(heading("A", 2), toggle(heading("B", 2), p("b")))
    ).toEqual([
      'container_toggle(heading("A"))',
      'container_toggle(heading("B"), paragraph("b"))',
    ]);
  });

  it("includes a toggle heading of a lower level", () => {
    expect(
      toggleFirstBlock(
        heading("A", 2),
        toggle(heading("B", 3), p("b")),
        toggle(heading("C", 2), p("c"))
      )
    ).toEqual([
      'container_toggle(heading("A"), container_toggle(heading("B"), paragraph("b")))',
      'container_toggle(heading("C"), paragraph("c"))',
    ]);
  });

  it("includes a toggle with a paragraph title, whatever its body contains", () => {
    expect(
      toggleFirstBlock(heading("A", 2), toggle(p("B"), heading("b", 1)), p("a"))
    ).toEqual([
      'container_toggle(heading("A"), container_toggle(paragraph("B"), heading("b")), paragraph("a"))',
    ]);
  });
});
