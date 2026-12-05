import type { Command } from "prosemirror-state";
import { createEditorStateWithSelection, doc, p } from "@shared/test/editor";
import { chainTransactions } from "./chainTransactions";

describe("chainTransactions", () => {
  it("can be invoked more than once without losing commands", () => {
    const cmd1: Command = (state, dispatch) => {
      dispatch?.(state.tr.insertText("a", state.selection.from));
      return true;
    };
    const cmd2: Command = (state, dispatch) => {
      dispatch?.(state.tr.insertText("b", state.selection.from));
      return true;
    };
    const chained = chainTransactions(cmd1, cmd2);

    const runOnce = () => {
      const state = createEditorStateWithSelection(doc([p("x")]), 1);
      let next = state;
      chained(state, (tr) => {
        next = next.apply(tr);
      });
      return next.doc.textContent;
    };

    const first = runOnce();
    const second = runOnce();
    expect(first).toBe(second);
    expect(first).toContain("a");
    expect(first).toContain("b");
  });
});
