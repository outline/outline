import { Node, Schema } from "prosemirror-model";
import ExtensionManager from "../ExtensionManager";
import { richExtensions } from "../../nodes";
import { recreateTransform } from "./recreateTransform";

const extensionManager = new ExtensionManager(richExtensions);
const schema = new Schema({
  nodes: extensionManager.nodes,
  marks: extensionManager.marks,
});

const para = (text: string) =>
  Node.fromJSON(schema, {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });

const words = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`).join(" ");

describe("recreateTransform", () => {
  it("diffs a small text change word by word", () => {
    const tr = recreateTransform(
      para("one two three four"),
      para("one 2 three 4"),
      { complexSteps: false, wordDiffs: true }
    );

    expect(tr.steps).toHaveLength(2);
    expect(tr.doc.textContent).toBe("one 2 three 4");
  });

  it("replaces heavily rewritten text in one step", () => {
    const after = para(words("b", 1000));
    const tr = recreateTransform(para(words("a", 1000)), after, {
      complexSteps: false,
      wordDiffs: true,
    });

    expect(tr.steps).toHaveLength(1);
    expect(tr.doc.eq(after)).toBe(true);
  });
});
