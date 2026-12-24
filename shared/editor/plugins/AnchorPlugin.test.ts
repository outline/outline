// @vitest-isolate true
// @vitest-environment jsdom

import copy from "copy-to-clipboard";
import { Schema } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import type { Editor } from "~/editor";
import Heading from "../nodes/Heading";
import { anchorPlugin } from "./AnchorPlugin";

vi.mock("copy-to-clipboard", () => ({ default: vi.fn() }));

const onNotice = vi.fn();
const heading = new Heading();
heading.bindEditor({ props: { onNotice } } as unknown as Editor);

const schema = new Schema({
  nodes: {
    doc: { content: "heading+" },
    heading: heading.schema,
    text: { group: "inline" },
  },
});

describe("AnchorPlugin", () => {
  let view: EditorView;

  beforeEach(() => {
    view = new EditorView(document.body, {
      state: EditorState.create({
        doc: schema.node("doc", null, [schema.node("heading", { level: 3 })]),
        plugins: [...heading.plugins, anchorPlugin()],
      }),
    });
  });

  afterEach(() => {
    view.destroy();
    vi.clearAllMocks();
  });

  it("renders no uneditable elements inside an empty heading", () => {
    const title = view.dom.querySelector("h3");

    expect(title?.querySelector("[contenteditable=false], button")).toBeNull();
    expect(
      title?.previousElementSibling?.querySelector("button")
    ).not.toBeNull();
  });

  it("copies a link to the current text of the heading", () => {
    view.dispatch(view.state.tr.insertText("Title", 1));

    view.dom
      .querySelector("button")
      ?.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true })
      );

    expect(copy).toHaveBeenCalledWith(
      expect.stringMatching(/^http:\/\/localhost.*#h-title$/)
    );
    expect(onNotice).toHaveBeenCalledTimes(1);
  });
});
