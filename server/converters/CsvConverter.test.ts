import type { Node } from "prosemirror-model";
import { parser } from "@server/editor";
import { CsvConverter } from "./CsvConverter";

/**
 * Convert CSV to markdown, parse it with the editor and return the table cells.
 *
 * @param csv the CSV content.
 * @returns the text of each cell, row by row, with hard breaks as newlines.
 */
async function toRows(csv: string) {
  const doc = parser.parse(await CsvConverter.toMarkdown(csv));
  const tables: Node[] = [];
  doc?.descendants((node) => {
    if (node.type.name === "table") {
      tables.push(node);
    }
    return true;
  });
  expect(tables).toHaveLength(1);

  const rows: string[][] = [];
  tables[0].forEach((row) => {
    const cells: string[] = [];
    row.forEach((cell) => {
      expect(cell.childCount).toBe(1);
      cells.push(
        cell.textBetween(0, cell.content.size, "\n", (leaf) =>
          leaf.type.name === "br" ? "\n" : ""
        )
      );
    });
    rows.push(cells);
  });
  return { doc, rows };
}

describe("CsvConverter", () => {
  it("should keep a pipe in a cell", async () => {
    const { rows } = await toRows('name,cmd\nA,"ls | grep x"\nB,cat');
    expect(rows).toEqual([
      ["name", "cmd"],
      ["A", "ls | grep x"],
      ["B", "cat"],
    ]);
  });

  it("should keep backslashes in a cell", async () => {
    const { rows } = await toRows("path,x\nC:\\dir\\|y,\\n\\\\");
    expect(rows).toEqual([
      ["path", "x"],
      ["C:\\dir\\|y", "\\n\\\\"],
    ]);
  });

  it("should keep a multi-line cell in one row", async () => {
    const { rows } = await toRows(
      'name,notes\nA,"line one\nline two"\nB,ok\nC,"x\r\ny"'
    );
    expect(rows).toEqual([
      ["name", "notes"],
      ["A", "line one\nline two"],
      ["B", "ok"],
      ["C", "x\ny"],
    ]);
  });

  it("should pad rows with fewer cells", async () => {
    const { rows } = await toRows("name,role,team\nA,dev,core\nB,pm\nC,qa,web");
    expect(rows).toEqual([
      ["name", "role", "team"],
      ["A", "dev", "core"],
      ["B", "pm", ""],
      ["C", "qa", "web"],
    ]);
  });

  it("should widen the table for rows with more cells", async () => {
    const { rows } = await toRows("name,role\nA,dev\nB,pm,extra\nC,qa");
    expect(rows).toEqual([
      ["name", "role", ""],
      ["A", "dev", ""],
      ["B", "pm", "extra"],
      ["C", "qa", ""],
    ]);
  });

  it("should keep rows before the header as paragraphs", async () => {
    const { doc, rows } = await toRows(
      '"*Report*, a|b"\n"line 1\n- line 2"\nname,age\nJohn,25\nJane,24'
    );
    expect(doc?.child(0).textContent).toBe("*Report*, a|b");
    expect(doc?.child(1).type.name).toBe("paragraph");
    expect(
      doc
        ?.child(1)
        .textBetween(0, doc.child(1).content.size, "\n", (leaf) =>
          leaf.type.name === "br" ? "\n" : ""
        )
    ).toBe("line 1\n- line 2");
    expect(rows).toEqual([
      ["name", "age"],
      ["John", "25"],
      ["Jane", "24"],
    ]);
  });

  it("should not interpret markdown in cells", async () => {
    const cells = [
      "*bold*",
      "_em_",
      "`code`",
      "~~strike~~",
      "==mark==",
      "[a](https://x.y)",
      ":smile:",
      "!!required!!",
      "AT&amp;T",
      "a) b",
      "+++",
      "<br>",
      "$x$",
      "- item",
      "1. item",
      "# head",
      "> quote",
      "```",
      ":::info",
      "[x] done",
      "a\n- b",
      "a\n```\nb\n```",
    ];
    const csv = `v\n${cells.map((c) => `"${c}"`).join("\n")}`;
    const { doc, rows } = await toRows(csv);

    expect(rows).toEqual([["v"], ...cells.map((c) => [c])]);
    doc?.descendants((node) => {
      expect(node.marks).toEqual([]);
      return true;
    });
  });

  it("should reject a table that needs too much padding", async () => {
    const csv = `${"a\n".repeat(2000)}${",".repeat(1000)}b`;
    await expect(CsvConverter.toMarkdown(csv)).rejects.toThrow(
      "too many rows of different lengths"
    );
  });
});
