import { findNodes, parser, serializer } from "../../test/editor";
import ExtensionManager from "../lib/ExtensionManager";
import { ImageSource } from "../lib/FileHelper";
import { inlineExtensions } from "./index";

const findImageNode = (doc: ReturnType<typeof parser.parse>) => {
  const imageNode = findNodes(doc?.toJSON(), "image")[0];
  if (!imageNode?.attrs) {
    throw new Error("Expected image node with attributes");
  }
  return { ...imageNode, attrs: imageNode.attrs };
};

describe("Image node source attribute round-trip", () => {
  it("preserves diagrams.net source through markdown serialize → parse", () => {
    const doc = parser.parse(
      `![](https://example.com/diagram.svg "source=${ImageSource.DiagramsNet}")`
    );
    const imageNode = findImageNode(doc);
    expect(imageNode).toBeDefined();
    expect(imageNode.attrs.source).toBe(ImageSource.DiagramsNet);
  });

  it("serializes source tag back into markdown", () => {
    const doc = parser.parse(
      `![](https://example.com/diagram.svg "source=${ImageSource.DiagramsNet}")`
    );
    const markdown = serializer.serialize(doc);
    expect(markdown).toContain(`source=${ImageSource.DiagramsNet}`);
  });

  it("round-trips a diagrams.net image without losing source", () => {
    const original = `![](https://example.com/diagram.svg "source=${ImageSource.DiagramsNet}")`;
    const doc1 = parser.parse(original);
    const md1 = serializer.serialize(doc1);
    const doc2 = parser.parse(md1);
    const imageNode = findImageNode(doc2);
    expect(imageNode.attrs.source).toBe(ImageSource.DiagramsNet);
  });

  it("preserves source alongside size and title", () => {
    const doc = parser.parse(
      `![](https://example.com/diagram.svg "source=${ImageSource.DiagramsNet} Caption =100x100")`
    );
    const imageNode = findImageNode(doc);
    expect(imageNode.attrs.source).toBe(ImageSource.DiagramsNet);
    expect(imageNode.attrs.width).toBe(100);
    expect(imageNode.attrs.height).toBe(100);
  });

  it("does not set source for regular images", () => {
    const doc = parser.parse(`![](https://example.com/photo.png)`);
    const imageNode = findImageNode(doc);
    expect(imageNode.attrs.source).toBeFalsy();
  });

  it("does not leak source token into title", () => {
    const doc = parser.parse(
      `![](https://example.com/diagram.svg "source=${ImageSource.DiagramsNet} My Caption")`
    );
    const imageNode = findImageNode(doc);
    expect(imageNode.attrs.source).toBe(ImageSource.DiagramsNet);
    expect(imageNode.attrs.title).not.toContain("source=");
  });

  it("preserves source-like text inside a caption", () => {
    const doc = parser.parse(
      `![](https://example.com/diagram.svg "Caption source=example")`
    );
    const imageNode = findImageNode(doc);
    expect(imageNode.attrs.source).toBeFalsy();
    expect(imageNode.attrs.title).toBe("Caption source=example");
  });
});

describe("Image node markdown escaping", () => {
  const inlineSerializer = new ExtensionManager(inlineExtensions).serializer();

  it.each(["AT&amp;T", "status:ok:200"])(
    "preserves alt text %s in both image serializers",
    (alt) => {
      const doc = parser.parse(`![${alt}](https://x.com/a.png)`);
      for (const writer of [serializer, inlineSerializer]) {
        const reparsed = parser.parse(writer.serialize(doc));
        expect(findImageNode(reparsed).attrs.alt).toBe(alt);
      }
    }
  );

  it("round-trips an alt with several newlines", () => {
    const doc = parser.parse("![a](https://x.com/a.png)");
    const image = doc.firstChild?.firstChild;
    if (!image) {
      throw new Error("Expected image node");
    }
    const edited = doc.type.create(null, [
      doc.firstChild.type.create(null, [
        image.type.create({ ...image.attrs, alt: "a\n\n\nb" }),
      ]),
    ]);
    const imageNode = findImageNode(parser.parse(serializer.serialize(edited)));
    expect(imageNode.attrs.alt).toBe("ab");
    expect(imageNode.attrs.src).toBe("https://x.com/a.png");
  });

  it("round-trips a title that contains quotes and a backslash", () => {
    const doc = parser.parse('![pic](https://x.com/a.png "placeholder")');
    const image = doc.firstChild?.firstChild;
    if (!image) {
      throw new Error("Expected image node");
    }
    const edited = doc.type.create(null, [
      doc.firstChild.type.create(null, [
        image.type.create({ ...image.attrs, title: 'say "hi" \\ ok' }),
      ]),
    ]);
    const imageNode = findImageNode(parser.parse(serializer.serialize(edited)));
    expect(imageNode.attrs.title).toBe('say "hi" \\ ok');
    expect(imageNode.attrs.alt).toBe("pic");
  });

  it("round-trips a title with markdown characters inside a table", () => {
    const doc = parser.parse(
      '| ![pic](https://x.com/a.png "a\\|b *c* `d`") | x |\n|---|---|\n| 1 | 2 |'
    );
    const markdown = serializer.serialize(doc);
    expect(markdown).toContain('"a\\|b');
    expect(findImageNode(parser.parse(markdown)).attrs.title).toBe(
      "a|b *c* `d`"
    );
  });
});

describe("Image node link", () => {
  const href = "https://example.com/target";
  const linkMarks = [{ type: "link", attrs: { href } }];

  it("stores a link around an image in attrs.marks", () => {
    const image = parser.parse(`[![alt](/images/abstract.png)](${href})`)
      ?.firstChild?.firstChild;

    expect(image?.type.name).toBe("image");
    expect(image?.attrs.marks).toEqual(linkMarks);
    expect(image?.marks).toEqual([]);
  });

  it("keeps the link on text in the same link as an image", () => {
    const paragraph = parser.parse(
      `[![alt](/images/abstract.png) text](${href})`
    )?.firstChild;

    expect(paragraph?.child(0).attrs.marks).toEqual(linkMarks);
    expect(paragraph?.child(1).marks[0]?.attrs.href).toBe(href);
  });

  it("round-trips a linked image through markdown", () => {
    const markdown = `[![alt](/images/abstract.png)](${href})`;
    const output = serializer.serialize(parser.parse(markdown));

    expect(output.trim()).toBe(markdown);
    expect(findImageNode(parser.parse(output)).attrs.marks).toEqual(linkMarks);
  });

  it.each([
    ["an unbalanced parenthesis", "https://example.com/a\\)b", undefined],
    ["balanced parentheses", "https://example.com/a_(b)", undefined],
    ["a title", "https://example.com", "tooltip"],
    ["quotes and a backslash", "https://example.com", `a "b" 'c' (d) \\ e`],
  ])("round-trips an image link with %s", (_name, destination, title) => {
    const suffix = title ? ` "${title.replace(/["\\]/g, "\\$&")}"` : "";
    const doc = parser.parse(
      `[![alt](/images/abstract.png "caption")](${destination}${suffix})`
    );
    const linkHref = destination.replace(/\\/g, "");
    const { attrs } = findImageNode(doc);

    expect(attrs.title).toBe("caption");
    expect(attrs.marks).toEqual([
      {
        type: "link",
        attrs: title ? { href: linkHref, title } : { href: linkHref },
      },
    ]);
    expect(parser.parse(serializer.serialize(doc))?.toJSON()).toEqual(
      doc?.toJSON()
    );
  });

  it("round-trips an image link with pipes inside a table", () => {
    const doc = parser.parse(
      `| [![alt](/a.png)](https://example.com/?q=a\\|b "c\\|d") |\n|----|\n| cell |`
    );

    expect(findImageNode(doc).attrs.marks).toEqual([
      {
        type: "link",
        attrs: { href: expect.stringMatching(/a(\||%7C)b$/), title: "c|d" },
      },
    ]);
    expect(parser.parse(serializer.serialize(doc))?.toJSON()).toEqual(
      doc?.toJSON()
    );
  });
});
