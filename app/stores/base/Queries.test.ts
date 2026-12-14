import stores from "~/stores";
import { client } from "~/utils/ApiClient";
import type { QueryPage } from "./Queries";
import { Queries, QueryStatus } from "./Queries";

const post = vi.mocked(client.post);

describe("Queries", () => {
  it("should build equal keys for equal params, ignoring pagination", () => {
    expect(
      Queries.key("/documents.list", { sort: "title", direction: "ASC" })
    ).toEqual(
      Queries.key("/documents.list", {
        direction: "ASC",
        sort: "title",
        offset: 25,
        limit: 10,
      })
    );
    expect(Queries.key("/documents.list", { sort: "title" })).not.toEqual(
      Queries.key("/documents.viewed", { sort: "title" })
    );
  });

  it("should complete only when every page has resolved", () => {
    const queries = new Queries();
    const page = (offset: number) => ({ offset, limit: 2 });

    const query = queries.start("/x.list", page(0));
    queries.resolve(query, page(0), { ids: ["a", "b"], total: 5 });
    queries.start("/x.list", page(2));
    queries.start("/x.list", page(4));
    queries.resolve(query, page(4), { ids: ["e"], total: 5 });
    expect(query.isComplete).toBe(false);

    queries.resolve(query, page(2), { ids: ["c", "d"], total: 5 });
    expect(query?.isComplete).toBe(true);
  });

  it("should keep a failed page's error until that page succeeds", () => {
    const queries = new Queries();
    const page = (offset: number) => ({ offset, limit: 2 });

    const result = queries.start("/x.list", page(0));
    queries.resolve(result, page(0), { ids: ["a", "b"], total: 5 });
    queries.start("/x.list", page(2));
    queries.start("/x.list", page(4));
    queries.reject(result, page(2), new Error("failed"));
    queries.resolve(result, page(4), { ids: ["e"], total: 5 });
    expect(result.isComplete).toBe(false);
    expect(result.error?.message).toBe("failed");

    queries.start("/x.list", page(2));
    queries.resolve(result, page(2), { ids: ["c", "d"], total: 5 });
    expect(result.isComplete).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("should merge concurrent runs and run again when forced", async () => {
    const queries = new Queries();
    const fetch = vi.fn(() => Promise.resolve({ ids: ["a"] }));

    const first = queries.run("/x.info", { id: "a" }, fetch);
    const joined = queries.run("/x.info", { id: "a" }, fetch);
    expect(queries.get("/x.info", { id: "a" })?.isFetching).toBe(true);
    await Promise.all([first, joined]);
    expect(fetch).toHaveBeenCalledTimes(1);

    const second = queries.run("/x.info", { id: "a" }, fetch);
    const forced = queries.run("/x.info", { id: "a" }, fetch, true);
    await Promise.all([second, forced]);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(queries.get("/x.info", { id: "a" })?.status).toBe(
      QueryStatus.Loaded
    );
  });

  it("should record a failed run and rethrow", async () => {
    const queries = new Queries();

    await expect(
      queries.run("/x.info", { id: "a" }, () =>
        Promise.reject(new Error("Not found"))
      )
    ).rejects.toThrow("Not found");

    const query = queries.get("/x.info", { id: "a" });
    expect(query?.status).toBe(QueryStatus.Error);
    expect(query?.isFetching).toBe(false);
  });

  it("should stay loaded when a later refresh fails", () => {
    const queries = new Queries();

    const query = queries.start("/x.list");
    queries.resolve(query, undefined, { ids: ["a"] });
    queries.start("/x.list");
    queries.reject(query, undefined, new Error("Offline"));
    expect(query.status).toBe(QueryStatus.Loaded);
    expect(query?.error?.message).toBe("Offline");
  });

  it("should start a new request when the same page runs after clear", async () => {
    const queries = new Queries();
    const params = { offset: 0, limit: 2 };

    void queries.run("/x.list", params, () => new Promise(() => undefined));
    queries.clear();
    const fetch = vi.fn(() => Promise.resolve({ ids: ["a", "b"] }));
    await queries.run("/x.list", params, fetch);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(queries.get("/x.list").status).toBe(QueryStatus.Loaded);
  });

  it("should not let a request from before clear update the new query", async () => {
    const queries = new Queries();
    let resolveFresh = (_page: QueryPage) => {};

    await queries.run("/x.list", { offset: 0, limit: 2 }, async () => {
      queries.clear();
      void queries.run(
        "/x.list",
        { offset: 2, limit: 2 },
        () =>
          new Promise<QueryPage>((resolve) => {
            resolveFresh = resolve;
          })
      );
      return { ids: ["a", "b"] };
    });
    expect(queries.get("/x.list").isFetching).toBe(true);

    resolveFresh({ ids: ["c"] });
    await Promise.resolve();
    expect(queries.get("/x.list").pending).toBe(0);
  });
});

describe("Store list queries", () => {
  beforeEach(() => {
    stores.collections.clear();
    post.mockClear();
  });

  it("should not mark the unfiltered list loaded after a filtered request", async () => {
    post.mockResolvedValueOnce({
      data: [{ id: "archived", name: "Archived", archivedAt: "2026-01-01" }],
      pagination: { offset: 0, limit: 25, total: 1 },
    });
    await stores.collections.fetchArchived();

    expect(stores.collections.fetchArchived.query().isSettled).toBe(true);
    expect(stores.collections.fetchPage.query().isSettled).toBe(false);

    post.mockResolvedValueOnce({
      data: [{ id: "active", name: "Active" }],
      pagination: { offset: 0, limit: 25, total: 1 },
    });
    await stores.collections.fetchAll.ifNeeded();

    expect(stores.collections.fetchPage.query().isComplete).toBe(true);
    expect(stores.collections.fetchAll.query().isComplete).toBe(true);
  });

  it("should merge concurrent fetches of a model and report its status", async () => {
    const id = "6e8e6c2a-7d8b-4f5e-9a2d-3b4c5d6e7f80";
    post.mockResolvedValueOnce({ data: { id, name: "Fetched" } });

    const first = stores.collections.fetch(id);
    const joined = stores.collections.fetch(id);
    expect(stores.collections.isSettled(id)).toBe(false);

    const [model, joinedModel] = await Promise.all([first, joined]);
    expect(post).toHaveBeenCalledTimes(1);
    expect(joinedModel).toBe(model);
    expect(stores.collections.isSettled(id)).toBe(true);
  });

  it("should report a failed model fetch", async () => {
    const id = "7f9f7d3b-8e9c-4a6f-8b3e-4c5d6e7f8091";
    post.mockRejectedValueOnce(new Error("Failed"));

    await expect(stores.collections.fetch(id)).rejects.toThrow("Failed");
    expect(stores.collections.isSettled(id)).toBe(true);
  });

  it("should fetch all pages once, joining concurrent calls", async () => {
    const response = {
      data: [{ id: "active", name: "Active" }],
      pagination: { offset: 0, limit: 25, total: 1 },
    };
    post.mockResolvedValueOnce(response).mockResolvedValueOnce(response);

    await Promise.all([
      stores.collections.fetchAll.ifNeeded(),
      stores.collections.fetchAll.ifNeeded(),
    ]);
    stores.collections.add({ id: "added", name: "Added" });
    await stores.collections.fetchAll.ifNeeded();
    expect(post).toHaveBeenCalledTimes(1);

    stores.collections.clear();
    await stores.collections.fetchAll.ifNeeded();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("should track each named list fetch as its own query", async () => {
    post.mockResolvedValueOnce({
      data: [{ id: "8a0a8e4c-9fad-4b7a-9c4f-5d6e7f8091a2", title: "Recent" }],
      pagination: { offset: 0, limit: 25, total: 1 },
    });
    await stores.documents.fetchRecentlyUpdated({ limit: 25, offset: 0 });

    expect(stores.documents.fetchRecentlyUpdated.query().status).toBe(
      QueryStatus.Loaded
    );
    expect(stores.documents.fetchPopular.query().isSettled).toBe(false);
    expect(post).toHaveBeenCalledWith("/documents.list", {
      limit: 25,
      offset: 0,
    });
  });

  it("should apply the same defaults to a named request and its query", async () => {
    const { fetchPopular, fetchRecentlyUpdated } = stores.documents;
    const params = { collectionId: "collection" };
    post.mockResolvedValueOnce({ data: [] });

    await fetchPopular.ifNeeded(params);
    await fetchPopular.ifNeeded(params);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/documents.list", {
      ...params,
      sort: "popularityScore",
      direction: "DESC",
    });
    expect(fetchPopular.query(params).isSettled).toBe(true);
    expect(fetchRecentlyUpdated.query(params).isSettled).toBe(false);
  });

  it("should track group memberships by the resolved endpoint and ID", async () => {
    const { fetchPage } = stores.groupMemberships;
    post.mockResolvedValueOnce({ data: [] });
    await fetchPage({ documentId: "first" });
    await fetchPage.ifNeeded({ documentId: "first" });

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/documents.group_memberships", {
      id: "first",
    });
    expect(fetchPage.query({ documentId: "first" }).isSettled).toBe(true);
    expect(fetchPage.query({ documentId: "second" }).isSettled).toBe(false);
    expect(fetchPage.query({ collectionId: "first" }).isSettled).toBe(false);
    expect(fetchPage.query().isSettled).toBe(false);
  });

  it("should retry a failed full list even if its first page loaded", async () => {
    const { fetchPage, fetchAll } = stores.collections;
    const first = {
      data: [{ id: "first", name: "First" }],
      pagination: { offset: 0, limit: 1, total: 2 },
    };
    post
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new Error("Failed"));
    await expect(fetchAll.ifNeeded({ limit: 1 })).rejects.toThrow("Failed");

    expect(fetchPage.query().status).toBe(QueryStatus.Loaded);
    expect(fetchAll.query().status).toBe(QueryStatus.Error);
    expect(fetchAll.query().isComplete).toBe(false);

    post.mockResolvedValueOnce(first).mockResolvedValueOnce({
      data: [{ id: "second", name: "Second" }],
      pagination: { offset: 1, limit: 1, total: 2 },
    });
    await fetchAll.ifNeeded({ limit: 1 });
    expect(fetchAll.query().isComplete).toBe(true);
    expect(stores.collections.get("second")?.name).toBe("Second");
  });

  it("should fetch a first page only when it is not loaded or in flight", async () => {
    post.mockResolvedValueOnce({
      data: [{ id: "first", name: "First" }],
      pagination: { offset: 0, limit: 25, total: 1 },
    });

    await Promise.all([
      stores.collections.fetchPage.ifNeeded(),
      stores.collections.fetchPage.ifNeeded(),
    ]);
    await stores.collections.fetchPage.ifNeeded();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("should share query state without merging different pages or limits", async () => {
    const { fetchPage } = stores.collections;
    post
      .mockResolvedValueOnce({ data: [{ id: "first" }] })
      .mockResolvedValueOnce({ data: [{ id: "second" }] })
      .mockResolvedValueOnce({ data: [{ id: "first" }, { id: "second" }] });

    const pages = await Promise.all([
      fetchPage({ offset: 0, limit: 1 }),
      fetchPage({ offset: 1, limit: 1 }),
      fetchPage({ offset: 0, limit: 2 }),
    ]);
    expect(pages.map((page) => page.map((item) => item.id))).toEqual([
      ["first"],
      ["second"],
      ["first", "second"],
    ]);
    expect(fetchPage.query().isSettled).toBe(true);
  });

  it("should let an ifNeeded caller await the failure of a pending page", async () => {
    post.mockRejectedValueOnce(new Error("Failed"));
    const { fetchPage } = stores.collections;
    const first = fetchPage();
    const joined = fetchPage.ifNeeded();
    await expect(first).rejects.toThrow("Failed");
    await expect(joined).rejects.toThrow("Failed");
    expect(post).toHaveBeenCalledTimes(1);

    expect(fetchPage.query().status).toBe(QueryStatus.Error);
    expect(fetchPage.query().isFetching).toBe(false);
  });

  it("should start a new list request after clear", async () => {
    const { fetchPage } = stores.collections;
    post
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValueOnce({
        data: [{ id: "fresh", name: "Fresh" }],
        pagination: { offset: 0, limit: 25, total: 1 },
      });

    void fetchPage();
    stores.collections.clear();
    await fetchPage();

    expect(post).toHaveBeenCalledTimes(2);
    expect(fetchPage.query().status).toBe(QueryStatus.Loaded);
    expect(fetchPage.query().pending).toBe(0);
  });
});
