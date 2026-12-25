import type { Node } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { AllSelection, NodeSelection, TextSelection } from "prosemirror-state";
import {
  blockquote,
  bulletList,
  createEditorState,
  doc,
  p,
  schema,
} from "@shared/test/editor";
import ToggleBlock from "../nodes/ToggleBlock";
import { isWrapActive } from "../queries/isWrapActive";
import toggleWrap from "./toggleWrap";

const { container_notice, container_toggle, blockquote: quote } = schema.nodes;

const notice = (content: Node[]) => container_notice.create(null, content);
const toggle = (content: Node[]) => container_toggle.create(null, content);

/**
 * Selects from the start of one text to the end of another.
 */
function select(testDoc: Node, fromText: string, toText = fromText) {
  let from = -1;
  let to = -1;
  testDoc.descendants((node, pos) => {
    if (node.isText && node.text === fromText) {
      from = pos;
    }
    if (node.isText && node.text === toText) {
      to = pos + node.nodeSize;
    }
  });
  const state = createEditorState(testDoc);
  return state.apply(
    state.tr.setSelection(TextSelection.create(state.doc, from, to))
  );
}

/**
 * Runs a command and returns the resulting state.
 */
function run(state: ReturnType<typeof select>, command: Command) {
  let result = state;
  command(state, (tr) => {
    result = state.apply(tr);
  });
  result.doc.check();
  return result;
}

describe("toggleWrap", () => {
  const block = toggle([p("title"), p("content")]);

  describe("wrapping", () => {
    it.each([
      ["the title and content", "title", "content"],
      ["the title only", "title", "title"],
    ])("wraps a whole toggle block when %s is selected", (_name, from, to) => {
      const state = run(
        select(doc([p("before"), block]), from, to),
        toggleWrap(quote)
      );
      expect(state.doc.toJSON()).toEqual(
        doc([p("before"), blockquote([block])]).toJSON()
      );
      expect(isWrapActive(quote)(state)).toBe(true);
    });

    it("wraps a selected toggle block node", () => {
      const state = createEditorState(doc([block]));
      const result = run(
        state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 0))),
        toggleWrap(quote)
      );
      expect(result.doc.toJSON()).toEqual(doc([blockquote([block])]).toJSON());
    });

    it("wraps only the selected content in the body of a toggle block", () => {
      const state = run(select(doc([block]), "content"), toggleWrap(quote));
      expect(state.doc.toJSON()).toEqual(
        doc([toggle([p("title"), blockquote("content")])]).toJSON()
      );
    });

    it("wraps a toggle block in a notice", () => {
      const state = run(
        select(doc([block]), "title", "content"),
        toggleWrap(container_notice)
      );
      expect(state.doc.toJSON()).toEqual(doc([notice([block])]).toJSON());
    });

    it("wraps the whole document", () => {
      const state = createEditorState(doc([p("before"), block]));
      const result = run(
        state.apply(state.tr.setSelection(new AllSelection(state.doc))),
        toggleWrap(quote)
      );
      expect(result.doc.toJSON()).toEqual(
        doc([blockquote([p("before"), block])]).toJSON()
      );
    });
  });

  describe("unwrapping", () => {
    it.each([
      ["the title and content", "title", "content"],
      ["the title only", "title", "title"],
      ["the content only", "content", "content"],
    ])("keeps the toggle block when %s is selected", (_name, from, to) => {
      const state = run(
        select(doc([blockquote([block])]), from, to),
        toggleWrap(quote)
      );
      expect(state.doc.toJSON()).toEqual(doc([block]).toJSON());
    });

    it("keeps the toggle block in a notice", () => {
      const state = run(
        select(
          doc([notice([p("before"), blockquote([block])])]),
          "title",
          "content"
        ),
        toggleWrap(quote)
      );
      expect(state.doc.toJSON()).toEqual(
        doc([notice([p("before"), block])]).toJSON()
      );
    });

    it("ignores a selection edge at the end of the previous block", () => {
      const state = select(
        doc([notice([p("before"), blockquote([block])])]),
        "title",
        "content"
      );
      const endOfBefore = 2 + "before".length;
      const extended = state.apply(
        state.tr.setSelection(
          TextSelection.create(state.doc, endOfBefore, state.selection.to)
        )
      );
      expect(isWrapActive(quote)(extended)).toBe(true);
      expect(run(extended, toggleWrap(quote)).doc.toJSON()).toEqual(
        doc([notice([p("before"), block])]).toJSON()
      );
    });

    it("is not active when text before the quote is selected", () => {
      const state = select(
        doc([p("before"), blockquote([block])]),
        "before",
        "content"
      );
      expect(isWrapActive(quote)(state)).toBe(false);
    });

    it("lifts only the selected paragraph out of a quote", () => {
      const state = run(
        select(doc([blockquote([p("one"), p("two")])]), "two"),
        toggleWrap(quote)
      );
      expect(state.doc.toJSON()).toEqual(
        doc([blockquote("one"), p("two")]).toJSON()
      );
    });

    it("keeps a list in the quote", () => {
      const list = bulletList(["one", "two"]);
      const state = run(
        select(doc([blockquote([list])]), "two"),
        toggleWrap(quote)
      );
      expect(state.doc.toJSON()).toEqual(doc([list]).toJSON());
    });
  });
});

describe("container_toggle command", () => {
  it("does not add a quote in a notice", () => {
    const command = new ToggleBlock().commands({
      type: container_toggle,
      schema,
    })();
    if (!command) {
      throw new Error("Expected a command");
    }

    const state = run(
      select(doc([notice([p("before"), p("title")])]), "title"),
      command
    );
    const parent = state.doc.child(0);
    expect(parent.type.name).toBe("container_notice");
    expect(parent.child(1).type.name).toBe("container_toggle");
  });
});
