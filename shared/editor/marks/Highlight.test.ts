import { DOMParser, DOMSerializer } from "prosemirror-model";
import { schema } from "@shared/test/editor";

/**
 * Parses an HTML string with the editor schema, in the same way as pasted
 * content, and returns the resulting document as JSON.
 */
function parseHTML(html: string) {
  const element = document.createElement("div");
  element.innerHTML = html;
  return DOMParser.fromSchema(schema).parse(element).toJSON();
}

// Shared tests run in both node and jsdom; parsing HTML requires a DOM.
describe.runIf(typeof document !== "undefined")("highlight parsing", () => {
  it("parses a preset background color as the matching preset", () => {
    const doc = parseHTML(
      `<p><span style="background-color: #FDEA9B">text</span></p>`
    );
    expect(doc.content[0].content[0].marks).toEqual([
      { type: "highlight", attrs: { color: "yellow" } },
    ]);
  });

  it("matches a preset rendered translucently", () => {
    const doc = parseHTML(
      `<p><span style="background-color: rgba(253, 234, 155, 0.4)">text</span></p>`
    );
    expect(doc.content[0].content[0].marks).toEqual([
      { type: "highlight", attrs: { color: "yellow" } },
    ]);
  });

  it("ignores backgrounds that are not a preset color", () => {
    const doc = parseHTML(
      `<p><span style="background-color: rgb(147, 196, 125)">one</span><span style="background-color: #FDEA9C">two</span><span style="background-color: #ffffff">three</span><span style="background-color: transparent">four</span></p>`
    );
    expect(doc.content[0].content[0].marks).toBeUndefined();
    expect(doc.content[0].content).toHaveLength(1);
  });

  it("ignores a background inherited from a shaded table cell", () => {
    const doc = parseHTML(
      `<table><tbody><tr><td style="background-color: #FDEA9B"><p><span style="background-color: #FDEA9B">text</span></p></td></tr></tbody></table>`
    );
    const cell = doc.content[0].content[0].content[0];
    expect(cell.attrs.marks).toEqual([
      { type: "background", attrs: { color: "yellow" } },
    ]);
    expect(cell.content[0].content[0].marks).toBeUndefined();
  });

  it("ignores a background inherited through transparent ancestors", () => {
    const doc = parseHTML(
      `<table><tbody><tr><td style="background-color: #FDEA9B"><p style="background-color: transparent"><span style="background-color: #FDEA9B">text</span></p></td></tr></tbody></table>`
    );
    const cell = doc.content[0].content[0].content[0];
    expect(cell.content[0].content[0].marks).toBeUndefined();
  });

  it("keeps a highlight that differs from the table cell background", () => {
    const doc = parseHTML(
      `<table><tbody><tr><td style="background-color: #93c47d"><p><span style="background-color: #FDEA9B">text</span></p></td></tr></tbody></table>`
    );
    const cell = doc.content[0].content[0].content[0];
    expect(cell.content[0].content[0].marks).toEqual([
      { type: "highlight", attrs: { color: "yellow" } },
    ]);
  });
});

describe.runIf(typeof document !== "undefined")("highlight rendering", () => {
  function renderStyle(color: string | null) {
    const fragment = DOMSerializer.fromSchema(schema).serializeFragment(
      schema.nodes.paragraph.create(
        null,
        schema.text("text", [schema.marks.highlight.create({ color })])
      ).content
    );
    return (fragment.firstChild as HTMLElement).getAttribute("style");
  }

  it("renders a preset with its theme variable", () => {
    expect(renderStyle("yellow")).toEqual(
      "background-color: var(--highlight-yellow, #F6DFA8);"
    );
  });

  it("renders a preset that an earlier version stored as hex", () => {
    expect(renderStyle("#FDEA9B")).toEqual(renderStyle("yellow"));
    expect(renderStyle("#fdea9b")).toEqual(renderStyle("yellow"));
  });

  it("renders a highlight without a color as the first preset", () => {
    expect(renderStyle(null)).toEqual(renderStyle("yellow"));
  });

  it("renders an existing custom color", () => {
    expect(renderStyle("#123456")).toEqual(
      "background-color: rgba(18, 52, 86, 0.4);"
    );
  });
});
