// @vitest-environment jsdom

import { Schema } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import Heading from "../nodes/Heading";
import { AnchorPlugin } from "./AnchorPlugin";

const heading = new Heading();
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
    view = new EditorView(document.createElement("div"), {
      state: EditorState.create({
        schema,
        doc: schema.node("doc", null, [schema.node("heading", { level: 3 })]),
        plugins: [...heading.plugins, new AnchorPlugin()],
      }),
    });
    document.body.appendChild(view.dom);
  });

  afterEach(() => {
    view.destroy();
    view.dom.remove();
  });

  it("keeps the copy button outside the heading and updates its id", () => {
    const title = view.dom.querySelector("h3");
    const selector = "button.heading-anchor.heading-position-anchor";
    expect(title?.previousElementSibling?.matches(selector)).toBe(true);
    expect(title?.querySelector(".heading-anchor")).toBeNull();
    expect(title?.previousElementSibling?.id).toBe("h-");

    view.dispatch(view.state.tr.insertText("ni", 1));

    expect(view.dom.querySelector(`${selector}#h-ni + h3`)).not.toBeNull();
  });
});
