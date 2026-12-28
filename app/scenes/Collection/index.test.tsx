import { runInAction } from "mobx";
import { Provider } from "mobx-react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route } from "react-router-dom";
import { ActionContextProvider } from "~/hooks/useActionContext";
import stores from "~/stores";
import { client } from "~/utils/ApiClient";
import { NotFoundError } from "~/utils/errors";
import CollectionScene from "./index";

vi.mock("../Errors/Error404", () => ({ default: () => "Not found" }));

describe("Collection", () => {
  const collection = {
    id: "7d1f3c52-0b6e-4f7a-9a3d-5c2e8b1a4f60",
    urlId: "AbCdEfGhIj",
    url: "/collection/plans-AbCdEfGhIj",
    name: "Plans",
    permission: null,
  };
  const unreadable = {
    data: collection,
    policies: [
      { id: collection.id, abilities: { read: true, readDocument: false } },
    ],
  };
  let container: HTMLDivElement;
  let root: Root;
  let respond: (info: Promise<unknown>) => void;

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const info = new Promise((resolve) => {
      respond = resolve;
    });
    vi.mocked(client.post).mockImplementation((path) =>
      path === "/collections.info"
        ? info
        : Promise.resolve({ data: { pins: [] }, policies: [] })
    );
    runInAction(() => {
      stores.users.add({ id: "user", name: "Admin" });
      stores.auth.currentUserId = "user";
    });
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    runInAction(() => {
      stores.auth.currentUserId = null;
      stores.users.clear();
      stores.collections.clear();
      stores.policies.clear();
    });
    vi.mocked(client.post).mockReset();
    vi.unstubAllGlobals();
  });

  const render = (slug: string) =>
    act(async () => {
      root.render(
        <Provider rootStore={stores}>
          <MemoryRouter initialEntries={[`/collection/${slug}`]}>
            <ActionContextProvider>
              <Route path="/collection/:collectionSlug">
                <CollectionScene />
              </Route>
            </ActionContextProvider>
          </MemoryRouter>
        </Provider>
      );
    });

  it.each([
    ["link", "plans-AbCdEfGhIj"],
    ["ID", collection.id],
  ])("shows not found for an unreadable collection by %s", async (_, slug) => {
    await render(slug);
    expect(container.textContent).not.toContain("Not found");

    await act(async () => respond(Promise.resolve(unreadable)));
    expect(container.textContent).toBe("Not found");
  });

  it("shows not found when the request fails", async () => {
    await render("plans-AbCdEfGhIj");
    await act(async () => respond(Promise.reject(new NotFoundError())));
    expect(container.textContent).toBe("Not found");
  });
});
