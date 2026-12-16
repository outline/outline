import { replaceMarkdownLinks } from "./markdown";

describe("replaceMarkdownLinks", () => {
  const toUpper = (href: string) => href.toUpperCase();

  it("replaces the destination of a link with brackets in its label", () => {
    expect(replaceMarkdownLinks("[a [b] c](./x.md)", toUpper)).toBe(
      "[a [b] c](./X.MD)"
    );
  });

  it("keeps escaped brackets in the label", () => {
    expect(
      replaceMarkdownLinks(String.raw`[Q \[Draft](./x.md)`, (href, label) =>
        label === String.raw`Q \[Draft` ? href.toUpperCase() : undefined
      )
    ).toBe(String.raw`[Q \[Draft](./X.MD)`);
  });

  it("replaces a destination with balanced parentheses", () => {
    expect(replaceMarkdownLinks("![](pic(copy).png)", toUpper)).toBe(
      "![](PIC(COPY).PNG)"
    );
    expect(replaceMarkdownLinks("![](<image (1).png>)", toUpper)).toBe(
      "![](IMAGE (1).PNG)"
    );
  });

  it("replaces the destinations of a linked image", () => {
    expect(replaceMarkdownLinks("[![img](a.png)](b.md)", toUpper)).toBe(
      "[![img](A.PNG)](B.MD)"
    );
  });

  it("replaces the destination of a link, leaving its label", () => {
    expect(replaceMarkdownLinks("see [other](./other.md)", toUpper)).toBe(
      "see [other](./OTHER.MD)"
    );
  });

  it("passes the label of a link and an image", () => {
    const labels: string[] = [];
    replaceMarkdownLinks("[one](a.md) and ![two](b.png)", (_href, label) => {
      labels.push(label);
      return undefined;
    });
    expect(labels).toEqual(["one", "two"]);
  });

  it("replaces the destination of an image", () => {
    expect(replaceMarkdownLinks("![alt](assets/a.png)", toUpper)).toBe(
      "![alt](ASSETS/A.PNG)"
    );
  });

  it("preserves a link title", () => {
    expect(
      replaceMarkdownLinks('![alt](assets/a.png "A caption")', toUpper)
    ).toBe('![alt](ASSETS/A.PNG "A caption")');
  });

  it("understands an angle bracketed destination", () => {
    expect(replaceMarkdownLinks("![alt](<assets/my a.png>)", toUpper)).toBe(
      "![alt](ASSETS/MY A.PNG)"
    );
  });

  it("preserves a title after an angle bracketed destination", () => {
    expect(replaceMarkdownLinks('[x](<my doc.md> "Title")', toUpper)).toBe(
      '[x](MY DOC.MD "Title")'
    );
  });

  it("leaves a link alone when the replacer returns undefined", () => {
    expect(replaceMarkdownLinks("[x](./y.md)", () => undefined)).toBe(
      "[x](./y.md)"
    );
  });

  it("leaves an unterminated angle bracket alone", () => {
    expect(replaceMarkdownLinks("[x](<unclosed)", toUpper)).toBe(
      "[x](<unclosed)"
    );
  });

  it("replaces every link in the text", () => {
    expect(replaceMarkdownLinks("[a](one.md) and [b](two.md)", toUpper)).toBe(
      "[a](ONE.MD) and [b](TWO.MD)"
    );
  });
});
