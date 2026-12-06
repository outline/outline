import { Node } from "prosemirror-model";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import nodesWithEmptyTextNode from "@server/test/fixtures/notion-page-with-empty-text-nodes.json";
import allNodes from "@server/test/fixtures/notion-page.json";
import type { ProsemirrorData, ProsemirrorDoc } from "@shared/types";
import type { NotionPage } from "./NotionConverter";
import { NotionConverter } from "./NotionConverter";

const generatedId = "550e8400-e29b-41d4-a716-446655440000";

function normalizeGeneratedIds(node: ProsemirrorDoc | ProsemirrorData) {
  if (node.type === "container_toggle" && node.attrs) {
    node.attrs.id = generatedId;
  }

  node.content?.forEach(normalizeGeneratedIds);
}

describe("NotionConverter", () => {
  it("converts a page", () => {
    const response = NotionConverter.page({
      children: allNodes,
    } as NotionPage);

    normalizeGeneratedIds(response);
    expect(response).toMatchSnapshot();
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });

  it("converts a page with empty text nodes", () => {
    const response = NotionConverter.page({
      children: nodesWithEmptyTextNode,
    } as NotionPage);

    normalizeGeneratedIds(response);
    expect(response).toMatchSnapshot();
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });

  it("drops an empty table", () => {
    const response = NotionConverter.page({
      children: [
        {
          object: "block",
          id: "1b32c2bb-bca8-8022-b490-e42a8f6b00f5",
          type: "table",
          has_children: false,
          table: {
            table_width: 0,
            has_column_header: false,
            has_row_header: false,
          },
        },
      ],
    } as unknown as NotionPage);

    expect(response.content).toEqual([]);
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });

  it("maps text and background colors to the nearest preset", () => {
    const text = (content: string, color: string) => ({
      type: "text",
      text: { content, link: null },
      plain_text: content,
      annotations: {
        bold: false,
        italic: false,
        strikethrough: false,
        underline: false,
        code: false,
        color,
      },
    });
    const response = NotionConverter.page({
      children: [
        {
          object: "block",
          id: "1b32c2bb-bca8-8022-b490-e42a8f6b00f6",
          type: "paragraph",
          has_children: false,
          paragraph: {
            color: "default",
            rich_text: [
              text("red", "red"),
              text("yellow", "yellow_background"),
              text("gray", "gray_background"),
              text("plain", "default"),
            ],
          },
        },
      ],
    } as unknown as NotionPage);

    const marks = response.content?.[0].content?.map((node) => node.marks);
    expect(marks).toEqual([
      [{ type: "text_color", attrs: { color: "#E5484D" } }],
      [{ type: "highlight", attrs: { color: "#FDEA9B" } }],
      [{ type: "highlight", attrs: { color: "#B4BCC8" } }],
      [],
    ]);
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });
});
