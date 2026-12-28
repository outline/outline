import { Schema } from "prosemirror-model";
import { EditorState, NodeSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import * as Toolbar from "radix-ui/toolbar";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ThemeProvider } from "styled-components";
import theme from "@shared/styles/theme";
import type { Editor } from "~/editor";
import EditorContext from "./EditorContext";
import { MediaDimension } from "./MediaDimension";

interface Size {
  width: number | null;
  height: number | null;
  lockAspectRatio?: boolean;
}

const mediaAttrs = { width: { default: null }, height: { default: null } };
const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    text: {},
    image: { group: "block", attrs: mediaAttrs, toDOM: () => ["div"] },
    video: { group: "block", attrs: mediaAttrs, toDOM: () => ["div"] },
    embed: {
      group: "block",
      attrs: { ...mediaAttrs, lockAspectRatio: { default: null } },
      toDOM: () => ["div"],
    },
  },
});

vi.mock("~/hooks/useMobile", () => ({ default: () => false }));

describe("MediaDimension", () => {
  let container: HTMLDivElement;
  let root: Root;
  let view: EditorView;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    view.destroy();
    container.remove();
    vi.unstubAllGlobals();
  });

  /** Renders the inputs for a 600x300 file in an editor that is 700px wide. */
  function setup(
    size: Size,
    type: "image" | "video" | "embed" = "image",
    loaded = true
  ) {
    const doc = schema.node("doc", null, [schema.node(type, size)]);
    const nodeView = () => {
      const dom = document.createElement("div");
      const media = document.createElement(type === "image" ? "img" : "video");
      media.className = "image-handle";
      const [width, height] =
        type === "image"
          ? ["naturalWidth", "naturalHeight"]
          : ["videoWidth", "videoHeight"];
      Object.defineProperty(media, width, { value: loaded ? 600 : 0 });
      Object.defineProperty(media, height, { value: loaded ? 300 : 0 });
      dom.appendChild(media);
      return { dom };
    };
    view = new EditorView(
      container.appendChild(document.createElement("div")),
      {
        state: EditorState.create({
          doc,
          selection: NodeSelection.create(doc, 0),
        }),
        nodeViews: { image: nodeView, video: nodeView },
      }
    );
    Object.defineProperty(view.dom, "clientWidth", { value: 700 });
    view.dom.style.padding = "0px";

    const resize = vi.fn((attrs: Size) => {
      const { tr } = view.state;
      tr.setNodeMarkup(0, undefined, attrs);
      view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, 0)));
      view.focus();
      render();
    });
    const toolbar = container.appendChild(document.createElement("div"));
    root = createRoot(toolbar);

    // A new context value is needed for the toolbar to read the new state.
    const render = () =>
      root.render(
        <ThemeProvider theme={theme}>
          <EditorContext.Provider
            value={
              {
                view,
                commands: {
                  resizeImage: resize,
                  resizeVideo: resize,
                  resizeEmbed: resize,
                },
              } as unknown as Editor
            }
          >
            <Toolbar.Root>
              <MediaDimension tooltip="Width × Height" />
            </Toolbar.Root>
          </EditorContext.Provider>
        </ThemeProvider>
      );
    act(render);

    const [width, height] = Array.from(
      toolbar.querySelectorAll<HTMLInputElement>("input")
    );
    return { width, height, resize };
  }

  function type(input: HTMLInputElement, value: string) {
    act(() => {
      input.focus();
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function press(input: HTMLInputElement, key: string) {
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
  }

  it("keeps a width typed for an image without a stored size", () => {
    const { width, height, resize } = setup({ width: null, height: null });
    type(width, "400");
    act(() => height.focus());

    expect(resize).toHaveBeenLastCalledWith({ width: 400, height: 200 });
    expect([width.value, height.value]).toEqual(["400", "200"]);
    expect(document.activeElement).toBe(height);
  });

  it("keeps a height typed for an image without a stored size", () => {
    const { height, resize } = setup({ width: null, height: null });
    type(height, "100");
    press(height, "Enter");

    expect(resize).toHaveBeenLastCalledWith({ width: 200, height: 100 });
  });

  it.each(["image", "video"] as const)(
    "sets the missing height of a %s with only a stored width",
    (nodeType) => {
      const { width, height, resize } = setup(
        { width: 300, height: null },
        nodeType
      );
      type(width, "200");
      act(() => height.focus());

      expect(resize).toHaveBeenLastCalledWith({ width: 200, height: 100 });
    }
  );

  it("keeps the stored aspect ratio of a sized image", () => {
    const { width, height, resize } = setup({ width: 400, height: 100 });
    type(width, "200");
    act(() => height.focus());

    expect(resize).toHaveBeenLastCalledWith({ width: 200, height: 50 });
  });

  it.each([
    { lockAspectRatio: true, expected: { width: 400, height: 240 } },
    { lockAspectRatio: false, expected: { width: 400, height: 300 } },
  ])(
    "resizes an embed when the lock is $lockAspectRatio",
    ({ lockAspectRatio, expected }) => {
      const { width, height, resize } = setup(
        { width: 500, height: 300, lockAspectRatio },
        "embed"
      );
      type(width, "400");
      act(() => height.focus());

      expect(resize).toHaveBeenLastCalledWith(expected);
    }
  );

  it("restores the stored size when an input is cleared", () => {
    const { width, height, resize } = setup({ width: 400, height: 200 });
    type(width, "");
    act(() => height.focus());

    expect(resize).not.toHaveBeenCalled();
    expect(width.value).toBe("400");
  });

  it("discards the typed value on Escape", () => {
    const { width, height, resize } = setup({ width: null, height: null });
    type(width, "400");
    press(width, "Escape");
    act(() => height.focus());

    expect(resize).not.toHaveBeenCalled();
    expect(width.value).toBe("");
  });

  it("does not resize an image that is not loaded and has no stored size", () => {
    const { width, height, resize } = setup(
      { width: null, height: null },
      "image",
      false
    );
    type(width, "400");
    act(() => height.focus());

    expect(resize).not.toHaveBeenCalled();
  });

  it("steps from the shown size when no size is stored", () => {
    const { width, resize } = setup({ width: null, height: null });
    act(() => width.focus());
    press(width, "ArrowUp");

    expect(resize).toHaveBeenLastCalledWith({ width: 601, height: 301 });
  });

  it("describes the allowed range when a value is outside of it", () => {
    const { width, height, resize } = setup({ width: null, height: null });
    const hint = (input: HTMLInputElement) =>
      document.getElementById(input.getAttribute("aria-describedby") ?? "")
        ?.textContent;

    type(width, "5000");
    press(width, "Enter");
    expect(width.value).toBe("5000");
    expect(width.getAttribute("aria-invalid")).toBe("true");
    expect(hint(width)).toBe("Width must be between 50 and 700 pixels");

    act(() => height.focus());
    expect(width.value).toBe("");
    expect(width.getAttribute("aria-invalid")).toBe("false");

    type(height, "10");
    press(height, "Enter");
    expect(hint(height)).toBe(
      "Height must be between 50 and 350 pixels to keep the aspect ratio"
    );
    expect(resize).not.toHaveBeenCalled();
  });
});
