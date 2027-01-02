import { createEditorState, doc, p } from "@shared/test/editor";
import { EditorView } from "prosemirror-view";
import { isBrowser } from "../../utils/browser";
import { CompositionCaretPlugin } from "./CompositionCaretPlugin";

describe.runIf(isBrowser)("CompositionCaretPlugin", () => {
  let view: EditorView;

  beforeEach(() => {
    view = new EditorView(document.body, {
      state: createEditorState(doc(p("hello")), [new CompositionCaretPlugin()]),
    });
  });

  afterEach(() => {
    view.destroy();
    vi.restoreAllMocks();
  });

  /** Selects text, starts a composition on the target, and returns the calls that set the caret. */
  const compose = (anchor: number, head: number, target: Element) => {
    const text = view.domAtPos(2).node;
    document.getSelection()?.setBaseAndExtent(text, anchor, text, head);

    const collapse = vi.spyOn(Selection.prototype, "collapse");
    target.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true })
    );
    return collapse.mock.calls.map(([node, offset]) => [
      node?.textContent,
      offset,
    ]);
  };

  it("sets the caret again when a composition starts", () => {
    expect(compose(2, 2, view.dom)).toEqual([["hello", 2]]);
  });

  it("does not change a range, or the caret of an element in the editor", () => {
    expect(compose(0, 3, view.dom)).toEqual([]);
    expect(compose(2, 2, view.dom.children[0])).toEqual([]);
  });
});
