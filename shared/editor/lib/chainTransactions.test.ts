import { EditorState } from "prosemirror-state";
import type { Command, Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { schema } from "@shared/test/editor";
import { chainTransactions } from "./chainTransactions";

const insertText =
  (text: string): Command =>
  (state, dispatch) => {
    dispatch?.(state.tr.insertText(text, state.doc.content.size - 1));
    return true;
  };

function createState() {
  return EditorState.create({
    doc: schema.node("doc", null, [schema.node("paragraph")]),
  });
}

describe("chainTransactions", () => {
  it("should apply each command to the state produced by the previous one", () => {
    let state = createState();
    const dispatch = (tr: Transaction) => {
      state = state.apply(tr);
    };

    chainTransactions(insertText("a"), insertText("b"))(state, dispatch);

    expect(state.doc.textContent).toEqual("ab");
  });

  it("should use the view state when the view appends transactions on dispatch", () => {
    // Simulates a view whose plugins dispatch an additional transaction
    // synchronously after each update, so the view state moves past the state
    // that the chain would derive locally.
    const view = {
      state: createState(),
      dispatch(tr: Transaction) {
        this.state = this.state.apply(tr);
        if (!this.state.doc.textContent.endsWith("!")) {
          this.state = this.state.apply(
            this.state.tr.insertText("!", this.state.doc.content.size - 1)
          );
        }
      },
    };
    const dispatch = (tr: Transaction) => view.dispatch(tr);

    chainTransactions(insertText("a"), insertText("b"))(
      view.state,
      dispatch,
      view as unknown as EditorView
    );

    expect(view.state.doc.textContent).toEqual("a!b!");
  });

  it("should fall back to the local state when dispatch does not update the view", () => {
    const initial = createState();
    const view = { state: initial };
    const trs: Transaction[] = [];

    chainTransactions(insertText("a"), insertText("b"))(
      initial,
      (tr) => trs.push(tr),
      view as unknown as EditorView
    );

    expect(trs).toHaveLength(2);
    expect(trs[1].before.textContent).toEqual("a");
  });
});
