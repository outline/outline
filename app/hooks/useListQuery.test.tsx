import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import stores from "~/stores";
import { client } from "~/utils/ApiClient";
import { type ListQueryState, useListQuery } from "./useListQuery";

const post = vi.mocked(client.post);

interface Props {
  onRender: (state: ListQueryState) => void;
  filter: string;
}

// Not an observer, so updates must come from the hook's own subscription.
function Harness({ onRender, filter }: Props) {
  onRender(useListQuery(stores.documents.fetchPopular, { filter }));
  return null;
}

describe("useListQuery", () => {
  let root: Root;

  beforeAll(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  });

  beforeEach(() => {
    stores.documents.clear();
    root = createRoot(document.createElement("div"));
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it("re-renders as the query starts and settles", async () => {
    let resolve: (value: unknown) => void = () => undefined;
    post.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const states: ListQueryState[] = [];
    const onRender = (state: ListQueryState) => states.push(state);

    act(() => root.render(<Harness onRender={onRender} filter="a" />));
    expect(states.at(-1)).toMatchObject({
      isSettled: false,
      isFetching: false,
    });

    let request: Promise<unknown> = Promise.resolve();
    act(() => {
      request = stores.documents.fetchPopular({ filter: "a", limit: 25 });
    });
    expect(states.at(-1)).toMatchObject({ isSettled: false, isFetching: true });

    await act(async () => {
      resolve({ data: [], pagination: { offset: 0, limit: 25, total: 0 } });
      await request;
    });
    expect(states.at(-1)).toMatchObject({
      isSettled: true,
      isFetching: false,
      isComplete: true,
    });
  });

  it("reads the query for new params", async () => {
    post.mockResolvedValueOnce({ data: [], pagination: { total: 0 } });
    await stores.documents.fetchPopular({ filter: "b" });
    const states: ListQueryState[] = [];
    const onRender = (state: ListQueryState) => states.push(state);

    act(() => root.render(<Harness onRender={onRender} filter="a" />));
    expect(states.at(-1)?.isSettled).toBe(false);

    act(() => root.render(<Harness onRender={onRender} filter="b" />));
    expect(states.at(-1)?.isSettled).toBe(true);
  });
});
