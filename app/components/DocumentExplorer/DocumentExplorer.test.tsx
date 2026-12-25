import { Provider } from "mobx-react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ThemeProvider } from "styled-components";
import { light } from "@shared/styles/theme";
import type { NavigationNode } from "@shared/types";
import { NavigationNodeType } from "@shared/types";
import { ActionContextProvider } from "~/hooks/useActionContext";
import stores from "~/stores";
import DocumentExplorer from "./DocumentExplorer";

vi.mock("~/hooks/useCurrentUser", () => ({ default: () => ({ id: "user" }) }));

const buildNode = (
  id: string,
  type: NavigationNodeType,
  parent: NavigationNode | null
): NavigationNode => {
  const node: NavigationNode = {
    id,
    type,
    title: id,
    url: "",
    parent,
    depth: (parent?.depth ?? 0) + 1,
    collectionId: "collection",
    children: [],
  };
  parent?.children.push(node);
  return node;
};

describe("DocumentExplorer", () => {
  let container: HTMLDivElement;
  let root: Root;
  let items: NavigationNode[];

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const collection = buildNode(
      "collection",
      NavigationNodeType.Collection,
      null
    );
    buildNode("first", NavigationNodeType.Document, collection);
    buildNode("second", NavigationNodeType.Document, collection);
    items = [collection];
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const option = (title: string) => {
    const match = Array.from(
      container.querySelectorAll<HTMLElement>('[role="option"]')
    ).find((element) => element.textContent?.includes(title));
    if (!match) {
      throw new Error(`No option for ${title}`);
    }
    return match;
  };

  const click = (element: Element) =>
    act(() => {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

  const render = (element: React.ReactNode) =>
    act(() => {
      root.render(
        <Provider rootStore={stores}>
          <ThemeProvider theme={light}>
            <ActionContextProvider>{element}</ActionContextProvider>
          </ThemeProvider>
        </Provider>
      );
    });

  it("replaces the selection by default", () => {
    const handleSelect = vi.fn();
    render(
      <DocumentExplorer
        items={items}
        defaultValue="first"
        onSelect={handleSelect}
        onSubmit={vi.fn()}
        showDocuments
      />
    );
    click(option("second"));
    expect(handleSelect.mock.lastCall?.[0].id).toBe("second");
  });

  it("selects several items, and drops those included by an ancestor", () => {
    const handleSelect = vi.fn();
    const selected = () =>
      handleSelect.mock.lastCall?.[0].map((node: NavigationNode) => node.id);
    render(
      <DocumentExplorer
        items={items}
        defaultValue="first"
        onSelect={handleSelect}
        multiple
        showDocuments
      />
    );

    click(option("second"));
    expect(selected()).toEqual(["first", "second"]);

    click(option("first"));
    expect(selected()).toEqual(["second"]);

    click(option("collection"));
    expect(selected()).toEqual(["collection"]);
    expect(option("first").getAttribute("aria-selected")).toBe("true");

    click(option("first"));
    expect(selected()).toEqual(["collection"]);
  });
});
