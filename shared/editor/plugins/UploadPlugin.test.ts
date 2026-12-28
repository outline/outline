import { EditorView } from "prosemirror-view";
import env from "../../env";
import { createEditorState, doc, p } from "@shared/test/editor";
import FileHelper from "../lib/FileHelper";
import uploadPlaceholder from "../lib/uploadPlaceholder";
import { UploadPlugin } from "./UploadPlugin";

describe.runIf(typeof document !== "undefined")("UploadPlugin", () => {
  const originalUrl = env.URL;
  const uploadFile = vi.fn(async (_source: File | string) => "/uploaded");
  let view: EditorView;

  beforeEach(() => {
    env.URL = window.location.origin;
    vi.stubGlobal("ClipboardEvent", Event);
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL = vi.fn(() => "blob:preview");
        static revokeObjectURL = vi.fn();
      }
    );
    vi.spyOn(FileHelper, "getImageDimensions").mockResolvedValue({
      width: 100,
      height: 50,
    });
    view = new EditorView(null, {
      state: createEditorState(doc(p("")), [
        uploadPlaceholder,
        new UploadPlugin({ uploadFile }),
      ]),
    });
  });

  afterEach(() => {
    view.destroy();
    env.URL = originalUrl;
    uploadFile.mockClear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function paste(html: string, rtf: string, files: File[]) {
    const data = new Map([
      ["text/html", html],
      ["text/rtf", rtf],
    ]);
    const event = new ClipboardEvent("paste", { cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { files, getData: (type: string) => data.get(type) ?? "" },
    });
    view.dom.dispatchEvent(event);
  }

  it("keeps alt text for an unsupported picture and uploads the next image", async () => {
    paste(
      '<p>Start<img src="file:///first" alt="Chart"><img src="file:///second">End</p>',
      "{\\rtf1{\\pict\\emfblip 00}{\\pict\\pngblip 0102}}",
      []
    );

    expect(view.state.doc.textContent).toBe("StartChartEnd");
    await vi.waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(1));
    expect(uploadFile.mock.calls[0][0]).toMatchObject({
      type: "image/png",
      size: 2,
    });
    expect(view.state.doc.child(0).child(1).attrs).toMatchObject({
      src: "/uploaded",
      width: 100,
      height: 50,
    });
  });

  it("prefers the original image to a preview of the selection", async () => {
    paste('<p>Text<img src="file:///image"></p>', "{\\pict\\jpegblip 0102}", [
      new File([], "preview.png", { type: "image/png" }),
    ]);

    await vi.waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(1));
    expect(uploadFile.mock.calls[0][0]).toMatchObject({
      type: "image/jpeg",
      size: 2,
    });
  });

  it("uses clipboard files when RTF is unavailable", async () => {
    const file = new File([], "image.png", { type: "image/png" });
    paste('<p>Text<img src="file:///image"></p>', "", [file]);

    await vi.waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(1));
    expect(uploadFile.mock.calls[0][0]).toBe(file);
  });
});
