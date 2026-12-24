import type { Mark, Node } from "prosemirror-model";
import type { Selection } from "prosemirror-state";
import { AllSelection, NodeSelection, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import {
  codeBlock,
  createEditorState,
  doc,
  heading,
  p,
  schema,
} from "@shared/test/editor";
import { MentionType } from "@shared/types";
import type { Editor } from "~/editor";
import PasteHandler from "./PasteHandler";

const url = "https://example.com/page";
const { link, strong, code_inline } = schema.marks;

/**
 * Returns a paragraph that contains the text with the given mark.
 */
function marked(text: string, mark: Mark) {
  return schema.nodes.paragraph.create(null, schema.text(text, [mark]));
}

/**
 * Selects from the start of the first textblock to the end of the last.
 */
function selectText(node: Node) {
  return TextSelection.between(
    node.resolve(0),
    node.resolve(node.content.size)
  );
}

/**
 * Copies a selection of the source in one editor and pastes it over the first
 * paragraph of the target in another.
 */
function copyAndPaste(
  source: Node,
  select: (node: Node) => Selection = selectText,
  target = doc(p(""))
) {
  const handler = new PasteHandler();
  const view = new EditorView(null, {
    state: createEditorState(target, handler.plugins),
  });
  handler.bindEditor({ view, schema } as unknown as Editor);
  view.dispatch(view.state.tr.setSelection(selectText(target)));

  const { dom, text } = view.serializeForClipboard(select(source).content());
  const data: Record<string, string> = {
    "text/html": dom.innerHTML,
    "text/plain": text,
  };
  const event = Object.assign(new Event("paste"), {
    clipboardData: { getData: (type: string) => data[type] ?? "" },
  });
  view.pasteHTML(data["text/html"], event as unknown as ClipboardEvent);

  const result = view.state.doc;
  view.destroy();
  return { doc: result.toJSON(), menuOpen: handler.state.open };
}

describe("PasteHandler", () => {
  describe("content copied from the editor", () => {
    const linked = doc(marked(url, link.create({ href: url })));

    it.each([
      ["a linked url", linked],
      ["a url without a link", doc(p(url))],
      ["a url followed by a space", doc(p(`${url} `))],
      [
        "a url in a list item",
        doc(
          schema.nodes.bullet_list.create(
            null,
            schema.nodes.list_item.create(null, linked.firstChild)
          )
        ),
      ],
    ])("opens the menu for %s", (_name, source) => {
      const result = copyAndPaste(source);
      expect(result.menuOpen).toBe(true);
      expect(result.doc).toEqual(linked.toJSON());
    });

    it("links the selected text to the url", () => {
      const result = copyAndPaste(linked, selectText, doc(p("label")));
      expect(result.menuOpen).toBe(false);
      expect(result.doc).toEqual(
        doc(marked("label", link.create({ href: url }))).toJSON()
      );
    });

    it.each([
      ["a link with a label", doc(marked("label", link.create({ href: url })))],
      [
        "a link with the label of another url",
        doc(marked("https://example.org", link.create({ href: url }))),
      ],
      ["a url in text", doc(p(`${url} and text`))],
      ["several urls", doc([p(url), p(url)])],
      ["a formatted url", doc(marked(url, strong.create()))],
      [
        "a mention with a url as its label",
        doc(
          schema.nodes.paragraph.create(
            null,
            schema.nodes.mention.create({
              type: MentionType.URL,
              id: "mention",
              modelId: "model",
              label: url,
              href: url,
            })
          )
        ),
      ],
      ["inline code", doc(marked(url, code_inline.create()))],
      ["a code block", doc(codeBlock(url))],
    ])("keeps %s", (_name, source) => {
      const result = copyAndPaste(source);
      expect(result.menuOpen).toBe(false);
      expect(result.doc).toEqual(source.toJSON());
    });

    it.each([
      ["blockquote", schema.nodes.blockquote.create(null, p(url))],
      ["heading", heading(url)],
    ])("keeps a %s that is copied as a whole", (_name, block) => {
      const result = copyAndPaste(doc(block), (node) =>
        NodeSelection.create(node, 0)
      );
      expect(result.menuOpen).toBe(false);
      expect(result.doc.content[0]).toEqual(block.toJSON());
    });

    it("opens the menu when the whole document is a url", () => {
      const result = copyAndPaste(linked, (node) => new AllSelection(node));
      expect(result.menuOpen).toBe(true);
      expect(result.doc).toEqual(linked.toJSON());
    });
  });
});
