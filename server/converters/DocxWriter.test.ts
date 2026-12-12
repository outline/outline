import { Node } from "prosemirror-model";
import { HeadingPrefixStyle } from "@shared/types";
import { parser, schema } from "@server/editor";
import Logger from "@server/logging/Logger";
import ZipHelper from "@server/utils/ZipHelper";
import type { DocxImage } from "./DocxWriter";
import { toDocx } from "./DocxWriter";

const baseUrl = "https://example.outline.dev";
const attachmentId = "2a0e4f4e-7c4f-4a43-9c4a-1f3e0b6f1a2b";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64"
);

async function readDocx(buffer: Buffer) {
  const entries: Record<string, string> = {};
  await ZipHelper.walk(buffer, async (entry) => {
    entries[entry.fileName] = (
      await entry.readBuffer(4 * 1024 * 1024)
    ).toString();
  });
  return entries;
}

async function convert(
  markdown: string,
  images = new Map<string, DocxImage>(),
  headingPrefix?: HeadingPrefixStyle
) {
  const buffer = await toDocx(parser.parse(markdown)!, {
    title: "Test Title",
    baseUrl,
    images,
    headingPrefix,
  });
  return readDocx(buffer);
}

describe("toDocx", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should convert every node and mark in the schema", async () => {
    const warn = vi.spyOn(Logger, "warn");
    const text = (value: string, marks?: object[]) => ({
      type: "text",
      text: value,
      marks,
    });
    const paragraph = (...content: object[]) => ({
      type: "paragraph",
      content,
    });
    const doc = Node.fromJSON(schema, {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [text("Heading")] },
        paragraph(
          text("marks", [
            { type: "strong" },
            { type: "em" },
            { type: "underline" },
            { type: "strikethrough" },
            { type: "highlight" },
            { type: "text_color", attrs: { color: "red" } },
            { type: "link", attrs: { href: "https://example.com" } },
            { type: "comment", attrs: { id: "c1", userId: "u1" } },
            { type: "placeholder" },
          ]),
          text("code", [{ type: "code_inline" }]),
          { type: "br" },
          { type: "emoji", attrs: { "data-name": "smile" } },
          {
            type: "mention",
            attrs: { type: "user", label: "Ann", modelId: attachmentId },
          },
          { type: "math_inline", content: [text("x^2")] },
          { type: "image", attrs: { src: "https://example.com/a.png" } }
        ),
        { type: "blockquote", content: [paragraph(text("quote"))] },
        {
          type: "bullet_list",
          content: [{ type: "list_item", content: [paragraph(text("a"))] }],
        },
        {
          type: "ordered_list",
          content: [{ type: "list_item", content: [paragraph(text("b"))] }],
        },
        {
          type: "checkbox_list",
          content: [{ type: "checkbox_item", content: [paragraph(text("c"))] }],
        },
        { type: "code_block", content: [text("code")] },
        { type: "code_fence", content: [text("fence")] },
        { type: "math_block", content: [text("E = mc^2")] },
        { type: "container_notice", content: [paragraph(text("notice"))] },
        {
          type: "container_toggle",
          content: [paragraph(text("toggle")), paragraph(text("body"))],
        },
        {
          type: "table",
          content: [
            {
              type: "tr",
              content: [{ type: "th", content: [paragraph(text("h"))] }],
            },
            {
              type: "tr",
              content: [{ type: "td", content: [paragraph(text("d"))] }],
            },
          ],
        },
        { type: "hr" },
        { type: "attachment", attrs: { href: "/a.pdf", title: "File" } },
        { type: "embed", attrs: { href: "https://example.com/embed" } },
        { type: "video", attrs: { src: "/v.mp4", title: "Video" } },
      ],
    });

    // A new node or mark must be added to the fixture above, then handled.
    const nodes = new Set([doc.type.name]);
    const marks = new Set<string>();
    doc.descendants((node) => {
      nodes.add(node.type.name);
      node.marks.forEach((mark) => marks.add(mark.type.name));
    });
    expect(
      Object.keys(schema.nodes).filter((name) => !nodes.has(name))
    ).toEqual([]);
    expect(
      Object.keys(schema.marks).filter((name) => !marks.has(name))
    ).toEqual([]);

    await toDocx(doc, { title: "All", baseUrl, images: new Map() });
    expect(warn).not.toHaveBeenCalled();
  });

  it("should convert common blocks without warnings", async () => {
    const warn = vi.spyOn(Logger, "warn");
    const files = await convert(`## Heading

Some **bold**, *italic*, ~~strike~~ and \`code\` with a [link](https://example.com) and a [relative link](/doc/test).

- bullet
  - nested bullet

1. first
2. second

- [ ] todo
- [x] done

> A quote

:::info
A notice
:::

| Name | Value |
|------|-------|
| a    | 1     |

\`\`\`javascript
const x = 1;
const y = 2;
\`\`\`

Inline $x^2$ math.

$$
E = mc^2
$$

---
`);
    const xml = files["word/document.xml"];
    const rels = files["word/_rels/document.xml.rels"];

    expect(warn).not.toHaveBeenCalled();
    expect(xml).toContain("Test Title");
    expect(xml).toContain('w:pStyle w:val="Heading2"');
    expect(xml).toContain("<w:b/>");
    expect(xml).toContain("<w:i/>");
    expect(xml).toContain("<w:strike/>");
    expect(xml.match(/<w:numPr>/g)).toHaveLength(4);
    expect(xml.match(/<w14:checkbox>/g)).toHaveLength(2);
    expect(xml).toContain("<w:tbl>");
    expect(xml.match(/w:pStyle w:val="Code"/g)).toHaveLength(2);
    expect(xml.match(/<m:oMath>/g)).toHaveLength(2);
    expect(rels).toContain('Target="https://example.com/"');
    expect(rels).toContain(`Target="${baseUrl}/doc/test"`);
  });

  it("should start ordered lists at their order", async () => {
    const files = await convert(`3. third
4. fourth`);

    expect(files["word/numbering.xml"]).toContain('<w:start w:val="3"/>');
  });

  it("should number nested ordered lists as the editor does", async () => {
    const files = await convert(`1. one
   1. two
      1. three`);
    const numbering = files["word/numbering.xml"];

    expect(numbering).toContain('w:numFmt w:val="decimal"');
    expect(numbering).toContain('w:numFmt w:val="lowerLetter"');
    expect(numbering).toContain('w:numFmt w:val="lowerRoman"');
  });

  it("should separate adjacent boxes so they are not merged", async () => {
    const files = await convert(`:::info
One
:::

:::warning
Two
:::`);
    const xml = files["word/document.xml"];

    expect(xml.match(/<w:tbl>/g)).toHaveLength(2);
    expect(xml).toMatch(/<\/w:tbl><w:p>.*?<\/w:p><w:tbl>/);
  });

  it("should not link unsafe URLs", async () => {
    const files = await convert(`[click](javascript:alert(1))`);

    expect(files["word/document.xml"]).toContain("click");
    expect(files["word/_rels/document.xml.rels"]).not.toContain("javascript");
  });

  it("should embed images that are given", async () => {
    const files = await convert(
      `![A diagram](/api/attachments.redirect?id=${attachmentId})`,
      new Map([[attachmentId, { data: png, type: "png", width: 1, height: 1 }]])
    );

    expect(files["word/document.xml"]).toContain("<w:drawing>");
    expect(files["word/document.xml"]).toContain('descr="A diagram"');
    expect(
      Object.keys(files).some((name) => name.startsWith("word/media/"))
    ).toBe(true);
  });

  it("should embed public attachment URLs", async () => {
    const teamId = "6b1d3c1e-2f4a-4c5b-8d6e-7f8a9b0c1d2e";
    const files = await convert(
      `![Public](https://bucket.s3.amazonaws.com/public/${teamId}/${attachmentId}/image.png)`,
      new Map([[attachmentId, { data: png, type: "png", width: 1, height: 1 }]])
    );

    expect(files["word/document.xml"]).toContain("<w:drawing>");
  });

  it("should link images that are not given", async () => {
    const files = await convert(`![Remote](https://example.com/image.png)`);

    expect(files["word/document.xml"]).not.toContain("<w:drawing>");
    expect(files["word/document.xml"]).toContain("Remote");
    expect(files["word/_rels/document.xml.rels"]).toContain(
      'Target="https://example.com/image.png"'
    );
  });

  it("should prefix headings when the document numbers them", async () => {
    const files = await convert(
      `# One

## Two`,
      undefined,
      HeadingPrefixStyle.Numeric
    );

    expect(files["word/document.xml"]).toContain("1. ");
    expect(files["word/document.xml"]).toContain("1.1 ");
  });

  it("should keep table cell alignment on paragraphs", async () => {
    const files = await convert(`| Name |
|:----:|
| a    |`);

    expect(files["word/document.xml"]).toContain('<w:jc w:val="center"/>');
  });

  it("should not number headings in a notice in a table", async () => {
    const doc = Node.fromJSON(schema, {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tr",
              content: [
                {
                  type: "td",
                  content: [
                    {
                      type: "container_notice",
                      content: [
                        {
                          type: "heading",
                          attrs: { level: 1 },
                          content: [{ type: "text", text: "Inside" }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    const files = await readDocx(
      await toDocx(doc, {
        title: "Test Title",
        baseUrl,
        images: new Map(),
        headingPrefix: HeadingPrefixStyle.Numeric,
      })
    );

    expect(files["word/document.xml"]).toContain("Inside");
    expect(files["word/document.xml"]).not.toContain("1. ");
  });

  it("should show a list marker when an item starts with another block", async () => {
    const files = await convert(`1. ## Heading item
2. \`\`\`
   code item
   \`\`\``);
    const xml = files["word/document.xml"];

    expect(xml.match(/<w:numPr>/g)).toHaveLength(2);
    expect(xml).toMatch(/w:pStyle w:val="Heading2"\/><w:numPr>/);
    expect(xml).toContain("code item");
  });

  it("should skip columns covered by a rowspan when sizing cells", async () => {
    const cell = (text: string, attrs: object) => ({
      type: "td",
      attrs,
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    });
    const doc = Node.fromJSON(schema, {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tr",
              content: [
                cell("tall", { rowspan: 2, colwidth: [100] }),
                cell("b", { colwidth: [300] }),
              ],
            },
            { type: "tr", content: [cell("c", { colwidth: [300] })] },
          ],
        },
      ],
    });
    const xml = (
      await readDocx(
        await toDocx(doc, { title: "Test Title", baseUrl, images: new Map() })
      )
    )["word/document.xml"];
    const widths = [...xml.matchAll(/<w:tcW w:type="dxa" w:w="(\d+)"\/>/g)].map(
      (match) => match[1]
    );

    // The merged cell under "tall" is added by the library.
    expect(widths).toEqual(["1500", "4500", "1500", "4500"]);
  });

  it("should link document mentions to their anchor", async () => {
    const doc = Node.fromJSON(schema, {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "mention",
              attrs: {
                type: "document",
                label: "Doc",
                modelId: attachmentId,
                anchorId: "section",
              },
            },
          ],
        },
      ],
    });
    const files = await readDocx(
      await toDocx(doc, { title: "Test Title", baseUrl, images: new Map() })
    );

    // Word joins the anchor to the relationship target with a "#".
    expect(files["word/_rels/document.xml.rels"]).toContain(
      `Target="${baseUrl}/doc/${attachmentId}"`
    );
    expect(files["word/document.xml"]).toContain('w:anchor="section"');
  });

  it("should write preset colors as their light theme value", async () => {
    const doc = Node.fromJSON(schema, {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "colored",
              marks: [
                { type: "highlight", attrs: { color: "yellow" } },
                { type: "text_color", attrs: { color: "green" } },
              ],
            },
          ],
        },
      ],
    });
    const files = await readDocx(
      await toDocx(doc, { title: "Test Title", baseUrl, images: new Map() })
    );

    expect(files["word/document.xml"]).toContain('w:fill="F6DFA8"');
    expect(files["word/document.xml"]).toContain('w:val="007132"');
  });

  it("should keep links on embedded images", async () => {
    const doc = Node.fromJSON(schema, {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "image",
              attrs: {
                src: `/api/attachments.redirect?id=${attachmentId}`,
                marks: [
                  { type: "link", attrs: { href: "https://example.com/" } },
                ],
              },
            },
          ],
        },
      ],
    });
    const files = await readDocx(
      await toDocx(doc, {
        title: "Test Title",
        baseUrl,
        images: new Map([
          [attachmentId, { data: png, type: "png", width: 1, height: 1 }],
        ]),
      })
    );

    expect(files["word/document.xml"]).toMatch(
      /<w:hyperlink[^>]*>.*<w:drawing>/
    );
    expect(files["word/_rels/document.xml.rels"]).toContain(
      'Target="https://example.com/"'
    );
  });
});
