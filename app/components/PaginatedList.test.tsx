import { act } from "react";
import { createRoot } from "react-dom/client";
import { Pagination } from "@shared/constants";
import PaginatedList from "./PaginatedList";

vi.mock("~/hooks/useCurrentUser", () => ({ default: () => undefined }));
vi.mock("~/components/Waypoint", () => ({
  Waypoint: ({ onEnter }: { onEnter: () => void }) => (
    <button type="button" onClick={onEnter}>
      Load more
    </button>
  ),
}));

describe("PaginatedList", () => {
  it("renders pinned items beyond the last server page without fetching again", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    const root = createRoot(container);
    const fetch = vi.fn().mockResolvedValue([]);
    const items = Array.from(
      { length: Pagination.defaultLimit + 1 },
      (_, i) => ({
        id: String(i),
      })
    );

    try {
      await act(async () => {
        root.render(
          <PaginatedList
            fetch={fetch}
            items={items}
            renderItem={(item) => <span key={item.id}>{item.id}</span>}
          />
        );
      });
      expect(container.querySelectorAll("span")).toHaveLength(
        Pagination.defaultLimit
      );

      await act(async () => container.querySelector("button")?.click());

      expect(container.querySelectorAll("span")).toHaveLength(items.length);
      expect(container.querySelector("button")).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      act(() => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
