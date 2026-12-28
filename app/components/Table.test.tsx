import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ThemeProvider } from "styled-components";
import { light } from "@shared/styles/theme";
import ScrollContext from "./ScrollContext";
import Table, { type Column } from "./Table";

const data = Array.from({ length: 25 }, (_, index) => ({
  id: `${index}`,
  name: `Row ${index}`,
}));

const columns: Column<(typeof data)[number]>[] = [
  {
    type: "data",
    id: "name",
    header: "Name",
    accessor: (row) => row.name,
    component: (row) => row.name,
    width: "1fr",
  },
];

const sort = { id: "name", desc: false };

describe("Table", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const lastRow = () =>
    [...container.querySelectorAll("[data-index]")].at(-1)?.textContent;

  it("renders and fetches more rows as the scroll container scrolls", () => {
    const fetchNext = vi.fn();
    Object.defineProperty(container, "clientHeight", { value: 500 });
    Object.defineProperty(container, "scrollHeight", { value: 1250 });

    act(() => {
      root.render(
        <ThemeProvider theme={light}>
          <ScrollContext.Provider value={{ current: container }}>
            <Table
              data={data}
              columns={columns}
              sort={sort}
              onChangeSort={vi.fn()}
              loading={false}
              page={{ hasNext: true, fetchNext }}
              rowHeight={50}
            />
          </ScrollContext.Provider>
        </ThemeProvider>
      );
    });
    expect(lastRow()).toBe("Row 14");
    expect(fetchNext).not.toHaveBeenCalled();

    act(() => {
      container.scrollTop = 750;
      container.dispatchEvent(new Event("scroll"));
    });
    expect(lastRow()).toBe("Row 24");
    expect(fetchNext).toHaveBeenCalled();
  });
});
