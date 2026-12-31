import type { Node as ProsemirrorNode } from "prosemirror-model";
import type { Transaction } from "prosemirror-state";
import { Plugin } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { createEditorState, doc, p, schema } from "@shared/test/editor";
import { multiplayerPluginKey } from "../lib/multiplayer";
import uploadPlaceholderPlugin from "../lib/uploadPlaceholder";
import insertFiles from "./insertFiles";

const file = (name: string) =>
  schema.nodes.attachment.create({ title: name, href: `/${name}` });

const original = file("original.txt");

/**
 * Replaces the original file in a document that other users edit.
 *
 * @param initial - the document when the file picker opens.
 * @param whilePicking - the document when the file is chosen.
 * @param whileUploading - the document when the upload completes.
 * @returns the text or file name of each block in the resulting document.
 */
async function replaceOriginal(
  initial: ProsemirrorNode,
  whilePicking: ProsemirrorNode,
  whileUploading: ProsemirrorNode
) {
  const view = {
    isDestroyed: false,
    state: createEditorState(initial, [
      uploadPlaceholderPlugin,
      new Plugin({
        key: multiplayerPluginKey,
        multiplayer: {
          isRemoteTransaction: (tr: Transaction) => !!tr.getMeta("remote"),
        },
      }),
    ]),
    dispatch(tr: Transaction) {
      view.state = view.state.apply(tr);
    },
  };

  // Collaborative changes replace the whole document in one step.
  const receive = (next: ProsemirrorNode) => {
    const { tr } = view.state;
    view.dispatch(
      tr
        .replaceWith(0, tr.doc.content.size, next.content)
        .setMeta("remote", true)
    );
  };

  let pos = -1;
  initial.descendants((node, nodePos) => {
    if (node === original) {
      pos = nodePos;
    }
  });
  receive(whilePicking);

  let finishUpload = (_url: string) => {};
  const upload = new Promise<string>((resolve) => {
    finishUpload = resolve;
  });
  const editorView: Pick<EditorView, "state" | "dispatch" | "isDestroyed"> =
    view;

  await new Promise<void>((resolve, reject) => {
    insertFiles(
      editorView as EditorView,
      new Event("change"),
      pos,
      [new File(["new"], "new.txt", { type: "text/plain" })],
      {
        doc: initial,
        replaceExisting: true,
        uploadFile: () => upload,
        onFileUploadStop: resolve,
      }
    ).then(() => {
      receive(whileUploading);
      finishUpload("/new.txt");
    }, reject);
  });

  const blocks: string[] = [];
  view.state.doc.forEach((node) => {
    blocks.push(node.attrs.title ?? node.textContent);
  });
  return blocks;
}

describe("insertFiles", () => {
  const initial = doc([p("a"), original, p("b")]);

  it("replaces the original file after edits around it", async () => {
    expect(
      await replaceOriginal(
        initial,
        doc([p("one"), p("a"), original, p("b")]),
        doc([p("two"), p("one"), p("a!"), original, p("three"), p("b")])
      )
    ).toEqual(["two", "one", "a!", "new.txt", "three", "b"]);
  });

  it.each([
    ["deleted", [p("a"), p("b")]],
    ["replaced by another file", [p("a"), file("other.txt"), p("b")]],
  ])(
    "does not overwrite other blocks when the original is %s",
    async (_name, content) => {
      const changed = doc(content);
      const kept = content.map((node) => node.attrs.title ?? node.textContent);

      for (const whilePicking of [changed, initial]) {
        const blocks = await replaceOriginal(initial, whilePicking, changed);
        expect(blocks.filter((block) => block !== "new.txt")).toEqual(kept);
      }
    }
  );
});
