import { DOMParser, DOMSerializer } from "prosemirror-model";
import { schema, serializer } from "@shared/test/editor";

function render(color: string) {
  const paragraph = schema.nodes.paragraph.create(
    null,
    schema.text("text", [schema.marks.text_color.create({ color })])
  );
  const element = document.createElement("div");
  element.appendChild(
    DOMSerializer.fromSchema(schema).serializeFragment(paragraph.content)
  );
  return element;
}

describe("text_color", () => {
  it("serializes to markdown without color syntax", () => {
    const doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(
        null,
        schema.text("text", [
          schema.marks.text_color.create({ color: "#E5484D" }),
        ])
      ),
    ]);
    expect(serializer.serialize(doc).trim()).toEqual("text");
  });

  // Shared tests run in both node and jsdom; rendering HTML requires a DOM.
  describe.runIf(typeof document !== "undefined")("html", () => {
    it("round trips through HTML", () => {
      const element = render("#E5484D");
      expect(element.firstElementChild?.getAttribute("style")).toEqual(
        "color: var(--text-color-red, #A52A2B);"
      );

      const doc = DOMParser.fromSchema(schema).parse(element).toJSON();
      expect(doc.content[0].content[0].marks).toEqual([
        { type: "text_color", attrs: { color: "#E5484D" } },
      ]);
    });

    it("matches a preset in any letter case", () => {
      const element = render("#e5484d");
      expect(element.firstElementChild?.getAttribute("style")).toEqual(
        "color: var(--text-color-red, #A52A2B);"
      );
    });

    it("writes a color that is not a preset as is", () => {
      const element = render("#123456");
      expect(element.firstElementChild?.getAttribute("style")).toEqual(
        "color: rgb(18, 52, 86);"
      );
    });

    it("does not write an invalid color to the style attribute", () => {
      const element = render("red; background: url(x)");
      expect(element.innerHTML).toEqual("<span>text</span>");
    });
  });
});

// Shared tests run in both node and jsdom; parsing HTML requires a DOM.
describe.runIf(typeof document !== "undefined")("text_color parsing", () => {
  function parseMarks(html: string) {
    const element = document.createElement("div");
    element.innerHTML = `<p>${html}</p>`;
    const doc = DOMParser.fromSchema(schema).parse(element).toJSON();
    return doc.content[0].content[0].marks;
  }

  it("matches a pasted preset color, including its theme values", () => {
    expect(parseMarks(`<span style="color: #E5484D">text</span>`)).toEqual([
      { type: "text_color", attrs: { color: "#E5484D" } },
    ]);
    expect(
      parseMarks(`<span style="color: rgb(254, 155, 147)">text</span>`)
    ).toEqual([{ type: "text_color", attrs: { color: "#E5484D" } }]);
  });

  it("matches a pasted preset color on any element", () => {
    expect(parseMarks(`<strong style="color: #E5484D">text</strong>`)).toEqual([
      { type: "strong" },
      { type: "text_color", attrs: { color: "#E5484D" } },
    ]);
  });

  it("ignores a pasted color that is not a preset", () => {
    expect(
      parseMarks(`<span style="color: #000000">text</span>`)
    ).toBeUndefined();
  });

  it("reads a preset color and a preset background on the same span", () => {
    expect(
      parseMarks(
        `<span style="color: #3E8EE8; background-color: #FDEA9B">text</span>`
      )
    ).toEqual([
      { type: "highlight", attrs: { color: "#FDEA9B" } },
      { type: "text_color", attrs: { color: "#3E8EE8" } },
    ]);
  });
});
