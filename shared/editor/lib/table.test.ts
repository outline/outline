import { Schema } from "prosemirror-model";
import TableCell from "../nodes/TableCell";
import { TableMap } from "prosemirror-tables";
import { doc, table, td, tr } from "@shared/test/editor";
import {
  cellWidget,
  getCellAttrs,
  getCellSpan,
  getCellsStartingInColumn,
  getCellsStartingInRow,
  isValidCellAlignment,
  isValidCellMarks,
  isValidCellSpan,
  setCellAttrs,
} from "./table";

const schema = new Schema({
  nodes: {
    doc: { content: "text*" },
    text: {},
  },
  marks: {
    background: {
      attrs: { color: {} },
    },
    strong: {},
    em: {},
  },
});

describe("isValidCellSpan", () => {
  it("accepts positive integers up to the maximum span", () => {
    expect(isValidCellSpan(1)).toBe(true);
    expect(isValidCellSpan(1000)).toBe(true);
  });

  it("rejects spans that are too large", () => {
    expect(isValidCellSpan(1001)).toBe(false);
    expect(isValidCellSpan(50_000_000)).toBe(false);
  });
});

describe("isValidCellAlignment", () => {
  it("accepts null", () => {
    expect(isValidCellAlignment(null)).toBe(true);
  });

  it("accepts the three allowed alignment strings", () => {
    expect(isValidCellAlignment("left")).toBe(true);
    expect(isValidCellAlignment("center")).toBe(true);
    expect(isValidCellAlignment("right")).toBe(true);
  });

  it("rejects arbitrary strings", () => {
    expect(isValidCellAlignment("justify")).toBe(false);
    expect(isValidCellAlignment("LEFT")).toBe(false);
    expect(isValidCellAlignment("")).toBe(false);
  });

  it("rejects CSS injection payloads", () => {
    expect(
      isValidCellAlignment(
        "left; background-image: url(https://evil.example/exfil)"
      )
    ).toBe(false);
    expect(isValidCellAlignment("left; background: red")).toBe(false);
  });

  it("rejects non-string non-null values", () => {
    expect(isValidCellAlignment(undefined)).toBe(false);
    expect(isValidCellAlignment(0)).toBe(false);
    expect(isValidCellAlignment({})).toBe(false);
    expect(isValidCellAlignment([])).toBe(false);
  });
});

describe("isValidCellMarks", () => {
  it("accepts undefined and null", () => {
    expect(isValidCellMarks(undefined)).toBe(true);
    expect(isValidCellMarks(null)).toBe(true);
  });

  it("accepts an empty array", () => {
    expect(isValidCellMarks([])).toBe(true);
  });

  it("accepts a background mark with a valid 6-digit hex color", () => {
    expect(
      isValidCellMarks(
        [{ type: "background", attrs: { color: "#FDEA9B" } }],
        schema
      )
    ).toBe(true);
  });

  it("accepts a background mark with a valid 8-digit hex color", () => {
    expect(
      isValidCellMarks(
        [{ type: "background", attrs: { color: "#FDEA9BB3" } }],
        schema
      )
    ).toBe(true);
  });

  it("accepts a background mark with a valid 3-digit hex color", () => {
    expect(
      isValidCellMarks(
        [{ type: "background", attrs: { color: "#fff" } }],
        schema
      )
    ).toBe(true);
  });

  it("accepts a background mark with a valid 4-digit hex color", () => {
    expect(
      isValidCellMarks(
        [{ type: "background", attrs: { color: "#fff8" } }],
        schema
      )
    ).toBe(true);
  });

  it("rejects a background mark with a malformed 4-digit hex color", () => {
    expect(
      isValidCellMarks(
        [{ type: "background", attrs: { color: "#fffz" } }],
        schema
      )
    ).toBe(false);
  });

  it("accepts a background mark with a preset value", () => {
    expect(
      isValidCellMarks(
        [{ type: "background", attrs: { color: "red" } }],
        schema
      )
    ).toBe(true);
  });

  it("rejects a background mark with a color that is not a preset or hex", () => {
    expect(
      isValidCellMarks(
        [{ type: "background", attrs: { color: "teal" } }],
        schema
      )
    ).toBe(false);
  });

  it("rejects a background mark carrying a CSS injection payload", () => {
    expect(
      isValidCellMarks(
        [
          {
            type: "background",
            attrs: {
              color: "#fff; background-image: url(https://evil.example)",
            },
          },
        ],
        schema
      )
    ).toBe(false);
  });

  it("rejects a background mark with a missing color attr", () => {
    expect(isValidCellMarks([{ type: "background", attrs: {} }], schema)).toBe(
      false
    );
    expect(isValidCellMarks([{ type: "background" }], schema)).toBe(false);
  });

  it("rejects mark types that are not registered in the schema", () => {
    expect(isValidCellMarks([{ type: "not_a_mark" }], schema)).toBe(false);
  });

  it("does not check schema registration when no schema is provided", () => {
    expect(isValidCellMarks([{ type: "anything_goes" }])).toBe(true);
  });

  it("rejects non-array values", () => {
    expect(isValidCellMarks("marks")).toBe(false);
    expect(isValidCellMarks({})).toBe(false);
    expect(isValidCellMarks(42)).toBe(false);
  });

  it("rejects arrays containing malformed entries", () => {
    expect(isValidCellMarks([null], schema)).toBe(false);
    expect(isValidCellMarks(["strong"], schema)).toBe(false);
    expect(isValidCellMarks([{}], schema)).toBe(false);
    expect(isValidCellMarks([{ type: 123 }], schema)).toBe(false);
    expect(isValidCellMarks([{ type: "strong", attrs: "oops" }], schema)).toBe(
      false
    );
  });

  it("accepts registered marks without attrs", () => {
    expect(isValidCellMarks([{ type: "strong" }], schema)).toBe(true);
    expect(isValidCellMarks([{ type: "em" }], schema)).toBe(true);
  });
});

// Shared tests run in both node and jsdom; reading cell attributes requires a DOM.
describe.runIf(typeof document !== "undefined")("getCellAttrs", () => {
  const cell = (attributes: Record<string, string>) => {
    const element = document.createElement("td");
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, value);
    }
    return getCellAttrs(element);
  };

  it("reads the background written by the editor", () => {
    expect(cell({ "data-bgcolor": "#FDEA9B" }).marks).toEqual([
      { type: "background", attrs: { color: "#FDEA9B" } },
    ]);
  });

  it("reads a preset background styled by an external application", () => {
    expect(cell({ style: "background-color: #FDEA9B" }).marks).toEqual([
      { type: "background", attrs: { color: "yellow" } },
    ]);
    expect(
      cell({ style: "background-color: rgba(253, 234, 155, 0.35)" }).marks
    ).toEqual([{ type: "background", attrs: { color: "yellow" } }]);
  });

  it("ignores a background that is not a preset", () => {
    expect(cell({ style: "background-color: #93c47d" }).marks).toBeUndefined();
    expect(cell({ style: "background: yellow" }).marks).toBeUndefined();
  });

  it("reads valid spans and falls back to 1 for invalid spans", () => {
    expect(cell({ colspan: "2", rowspan: "3" })).toMatchObject({
      colspan: 2,
      rowspan: 3,
    });
    expect(cell({})).toMatchObject({ colspan: 1, rowspan: 1 });
    expect(cell({ colspan: "0", rowspan: "0" })).toMatchObject({
      colspan: 1,
      rowspan: 1,
    });
    expect(cell({ colspan: "1.5", rowspan: "abc" })).toMatchObject({
      colspan: 1,
      rowspan: 1,
    });
    expect(cell({ colspan: "50000000", rowspan: "50000000" })).toMatchObject({
      colspan: 1,
      rowspan: 1,
    });
  });

  it("ignores near-white and transparent cell backgrounds", () => {
    expect(cell({ style: "background-color: #ffffff" }).marks).toBe(undefined);
    expect(cell({ style: "background-color: transparent" }).marks).toBe(
      undefined
    );
    expect(cell({}).marks).toBe(undefined);
  });
});

describe("setCellAttrs", () => {
  const cellWithWidth = (width: number) =>
    doc([table([tr([td("A", { colwidth: [width] })])])])
      .child(0)
      .child(0)
      .child(0);

  it("marks cells in narrow columns", () => {
    expect(setCellAttrs(cellWithWidth(60))["data-narrow"]).toBe("true");
    expect(setCellAttrs(cellWithWidth(200))["data-narrow"]).toBeUndefined();
  });

  it("sums the widths of merged columns", () => {
    const cell = doc([
      table([tr([td("A", { colspan: 2, colwidth: [60, 200] })])]),
    ])
      .child(0)
      .child(0)
      .child(0);
    expect(setCellAttrs(cell)["data-narrow"]).toBeUndefined();
  });

  const yellow = TableCell.presetColors.find((p) => p.value === "yellow")!;

  const cellWithBackground = (color: string) =>
    doc([
      table([
        tr([td("A", { marks: [{ type: "background", attrs: { color } }] })]),
      ]),
    ])
      .child(0)
      .child(0)
      .child(0);

  it("renders a preset background with its theme variable", () => {
    expect(setCellAttrs(cellWithBackground("yellow")).style).toEqual(
      `--cell-bg-color: var(--cell-background-yellow, ${yellow.light}); --cell-text-color: initial;`
    );
  });

  it("renders a preset background that an earlier version stored as hex", () => {
    expect(setCellAttrs(cellWithBackground("#fdea9bb3"))).toEqual(
      setCellAttrs(cellWithBackground("yellow"))
    );
  });

  it("renders a custom background with a readable text color", () => {
    expect(setCellAttrs(cellWithBackground("#123456")).style).toEqual(
      "--cell-bg-color: #123456; --cell-text-color: #fff;"
    );
  });
});

describe("getCellSpan", () => {
  const map = TableMap.get(
    doc([
      table([
        tr([td("A", { rowspan: 2 }), td("B", { colspan: 2 })]),
        tr([td("C"), td("D")]),
        tr([td("E"), td("F"), td("G")]),
      ]),
    ]).child(0)
  );

  it("returns the rows spanned by a cell", () => {
    expect(getCellSpan(map, 0, 0, "row")).toEqual({ start: 0, end: 2 });
    expect(getCellSpan(map, 1, 0, "row")).toEqual({ start: 0, end: 2 });
    expect(getCellSpan(map, 2, 0, "row")).toEqual({ start: 2, end: 3 });
  });

  it("returns the columns spanned by a cell", () => {
    expect(getCellSpan(map, 0, 2, "column")).toEqual({ start: 1, end: 3 });
    expect(getCellSpan(map, 1, 2, "column")).toEqual({ start: 2, end: 3 });
  });

  it("returns the cells that start in a row or column", () => {
    const cell = (row: number, col: number) => map.map[row * map.width + col];
    expect(getCellsStartingInRow(map, 1)).toEqual([cell(1, 1), cell(1, 2)]);
    expect(getCellsStartingInColumn(map, 1)).toEqual([
      cell(0, 1),
      cell(1, 1),
      cell(2, 1),
    ]);
    expect(getCellsStartingInColumn(map, 2)).toEqual([cell(1, 2), cell(2, 2)]);
  });
});

describe("cellWidget", () => {
  it("places the widget at the start of the cell, before its content", () => {
    const toDOM = () => {
      throw new Error("Not rendered");
    };
    const widget = cellWidget(1, toDOM, { key: "grip" });

    expect(widget.from).toBe(2);
    expect(widget.spec.side).toBe(-1);
    expect(widget.spec.key).toBe("grip");
  });
});
