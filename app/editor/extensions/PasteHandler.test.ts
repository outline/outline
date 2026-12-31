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
  parser,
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

/**
 * Pastes a list of two links at the end of the "Links:" paragraph and converts
 * them to mentions, after any change made while the menu is open.
 */
function pasteLinksAsMentions(
  markdown: string,
  change?: (view: EditorView) => void
) {
  const handler = new PasteHandler();
  const target = parser.parse(markdown);
  const view = new EditorView(null, {
    state: createEditorState(target, handler.plugins),
  });
  handler.bindEditor({
    view,
    schema,
    pasteParser: parser,
  } as unknown as Editor);

  target.descendants((node, pos) => {
    if (node.isText && node.text === "Links:") {
      view.dispatch(
        view.state.tr.setSelection(
          TextSelection.create(target, pos + node.nodeSize)
        )
      );
    }
  });

  const text = `- ${url}/1\n- ${url}/2`;
  const event = Object.assign(new Event("paste"), {
    clipboardData: {
      getData: (type: string) => (type === "text/plain" ? text : ""),
    },
  });
  view.pasteText(text, event as unknown as ClipboardEvent);
  change?.(view);

  const before = view.state.doc;
  handler.commands({ schema }).mention_list({
    [`${url}/1`]: MentionType.URL,
    [`${url}/2`]: MentionType.Issue,
  })(view.state, view.dispatch);
  const after = view.state.doc;
  view.destroy();
  return { before, after };
}

/**
 * Returns the type and url of each mention in the document.
 */
function getMentions(node: Node) {
  const mentions: string[][] = [];
  node.descendants((child) => {
    if (child.type === schema.nodes.mention) {
      mentions.push([child.attrs.type, child.attrs.href]);
    }
  });
  return mentions;
}

/**
 * Returns the document as JSON with each mention changed back to its url.
 */
function withoutMentions(node: Node): unknown {
  return JSON.parse(JSON.stringify(node), (_key, value) =>
    value?.type === "mention" ? { type: "text", text: value.attrs.href } : value
  );
}

describe("PasteHandler", () => {
  describe("list of links converted to mentions", () => {
    const mentions = [
      [MentionType.URL, `${url}/1`],
      [MentionType.Issue, `${url}/2`],
    ];

    it.each([
      [
        "a bullet list",
        `- Setup **bold**\n\n  \`\`\`\n  code\n  \`\`\`\n\n  > quote\n\n  - [x] done\n- ${url}/1\n- Links:\n- After`,
      ],
      [
        "an ordered list",
        "3. Setup\n\n   ```\n   code\n   ```\n4. Links:\n5. After",
      ],
      ["a checkbox list", "- [x] Setup\n- [ ] Links:\n- [x] After"],
      ["a paragraph", "Links:\n\nAfter"],
    ])("only changes the pasted links in %s", (_name, markdown) => {
      const { before, after } = pasteLinksAsMentions(markdown);
      expect(getMentions(after)).toEqual(mentions);
      expect(withoutMentions(after)).toEqual(before.toJSON());
    });

    it("keeps changes made while the menu is open", () => {
      const { before, after } = pasteLinksAsMentions(
        "- Setup\n- Links:",
        (view) => {
          // Add text before the list, and to the end of the last link.
          view.dispatch(view.state.tr.insertText("more", 3));
          view.dispatch(view.state.tr.insertText(" text"));
        }
      );
      expect(getMentions(after)).toEqual(mentions.slice(0, 1));
      expect(withoutMentions(after)).toEqual(before.toJSON());
    });
  });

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
