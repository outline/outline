import { Provider } from "mobx-react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Pagination } from "@shared/constants";
import stores from "~/stores";
import { client } from "~/utils/ApiClient";
import PaginatedList from "./PaginatedList";

vi.mock("~/components/Waypoint", () => ({
  Waypoint: ({ onEnter }: { onEnter: () => void }) => (
    <button type="button" onClick={onEnter}>
      Load more
    </button>
  ),
}));

describe("PaginatedList", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it("observes the current list after clearing and reopening a query", async () => {
    const { notifications } = stores;
    const options = { archived: false };
    vi.mocked(client.post)
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [] });

    await act(async () => {
      root.render(
        <Provider rootStore={stores}>
          <PaginatedList
            fetch={notifications.fetchPage}
            options={options}
            loading={<span>Loading</span>}
            empty={<span>Empty</span>}
            renderItem={() => null}
          />
        </Provider>
      );
    });
    expect(container.textContent).toBe("Empty");

    act(() => notifications.clear());
    expect(container.textContent).toBe("Empty");

    act(() => {
      void notifications.fetchPage({ archived: true });
    });
    expect(container.textContent).toBe("Empty");

    act(() => {
      void notifications.fetchPage(options);
    });
    expect(container.textContent).toBe("Loading");

    await act(async () => {
      await notifications.fetchPage.ifNeeded(options);
    });
    expect(container.textContent).toBe("Empty");
  });

  it("renders cached items with a plain fetch callback", async () => {
    const fetch = vi.fn(async () => []);
    await act(async () => {
      root.render(
        <Provider rootStore={stores}>
          <PaginatedList
            fetch={fetch}
            items={[{ id: "cached" }]}
            renderItem={(item) => <span key={item.id}>{item.id}</span>}
          />
        </Provider>
      );
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe("cached");
  });

  it("renders pinned items beyond the last server page without fetching again", async () => {
    const fetch = vi.fn().mockResolvedValue([]);
    const items = Array.from(
      { length: Pagination.defaultLimit + 1 },
      (_, i) => ({
        id: String(i),
      })
    );

    await act(async () => {
      root.render(
        <Provider rootStore={stores}>
          <PaginatedList
            fetch={fetch}
            items={items}
            renderItem={(item) => <span key={item.id}>{item.id}</span>}
          />
        </Provider>
      );
    });
    expect(container.querySelectorAll("span")).toHaveLength(
      Pagination.defaultLimit
    );

    await act(async () => container.querySelector("button")?.click());

    expect(container.querySelectorAll("span")).toHaveLength(items.length);
    expect(container.querySelector("button")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
