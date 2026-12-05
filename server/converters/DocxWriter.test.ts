import { HeadingPrefixStyle } from "@shared/types";
import { parser, schema } from "@server/editor";
import Logger from "@server/logging/Logger";
import ZipHelper from "@server/utils/ZipHelper";
import type { DocxImage } from "./DocxWriter";
import { docxMarkTypes, docxNodeTypes, toDocx } from "./DocxWriter";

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

  it("should handle every node and mark in the schema", () => {
    const ignoredMarks = ["comment", "placeholder"];

    expect(
      Object.keys(schema.nodes).filter((name) => !docxNodeTypes.includes(name))
    ).toEqual([]);
    expect(
      Object.keys(schema.marks).filter(
        (name) => !docxMarkTypes.includes(name) && !ignoredMarks.includes(name)
      )
    ).toEqual([]);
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
});
