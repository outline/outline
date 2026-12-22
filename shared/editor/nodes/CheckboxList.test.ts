import { DOMParser } from "prosemirror-model";
import { schema, serializer } from "@shared/test/editor";

/**
 * Parses an HTML string with the editor schema, in the same way as pasted
 * content, and returns the resulting Markdown.
 */
function parseHTML(html: string) {
  const element = document.createElement("div");
  element.innerHTML = html;
  return serializer.serialize(DOMParser.fromSchema(schema).parse(element));
}

// Shared tests run in both node and jsdom; parsing HTML requires a DOM.
describe.runIf(typeof document !== "undefined")("checklist parsing", () => {
  it("parses a list of checkbox inputs as a checklist", () => {
    expect(
      parseHTML(
        `<ul><li><input type="checkbox" checked> done item</li><li><input type="checkbox"> open item</li></ul>`
      ).trim()
    ).toBe("- [x] done item\n- [ ] open item");
  });

  it("parses a nested list of checkbox inputs as a nested checklist", () => {
    expect(
      parseHTML(
        `<ul><li><input type="checkbox"> parent<ul><li><input type="checkbox" checked> child</li></ul></li></ul>`
      ).trim()
    ).toBe("- [ ] parent\n  - [x] child");
  });

  it("keeps a list without checkbox inputs as bullets", () => {
    expect(
      parseHTML(
        `<ul><li><input type="checkbox"> task</li><li>plain</li></ul>`
      ).trim()
    ).toBe("* task\n* plain");
  });

  it("keeps a list with trailing checkbox inputs as bullets", () => {
    expect(
      parseHTML(
        `<ul><li>Email notifications <input type="checkbox" checked></li></ul>`
      ).trim()
    ).toBe("* Email notifications");
  });
});
