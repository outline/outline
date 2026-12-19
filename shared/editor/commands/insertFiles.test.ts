import { EditorView } from "prosemirror-view";
import { createEditorState, doc, p } from "@shared/test/editor";
import uploadPlaceholderPlugin, {
  findPlaceholder,
} from "../lib/uploadPlaceholder";
import insertFiles from "./insertFiles";

describe.runIf(typeof document !== "undefined")("insertFiles", () => {
  it("inserts a placeholder when the position no longer exists", async () => {
    const state = createEditorState(doc([p("one"), p("two")]), [
      uploadPlaceholderPlugin,
    ]);
    const view = new EditorView(document.createElement("div"), { state });
    const file = new File(["content"], "notes.txt", { type: "text/plain" });
    let uploadId: string | undefined;

    await insertFiles(view, new Event("drop"), 500, [file], {
      isAttachment: true,
      uploadFile: (_file, options) => {
        uploadId = options?.id;
        return new Promise(() => undefined);
      },
    });

    expect(uploadId).toBeDefined();
    expect(findPlaceholder(view.state, uploadId ?? "")).not.toBeNull();
    view.destroy();
  });
});
