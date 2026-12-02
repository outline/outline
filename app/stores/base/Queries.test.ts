import stores from "~/stores";
import { client } from "~/utils/ApiClient";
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

    queries.start("/x.list", page(0));
    queries.resolve("/x.list", page(0), { ids: ["a", "b"], total: 5 });
    queries.start("/x.list", page(2));
    queries.start("/x.list", page(4));
    queries.resolve("/x.list", page(4), { ids: ["e"], total: 5 });

    const query = queries.get("/x.list");
    expect(query?.isComplete).toBe(false);

    queries.resolve("/x.list", page(2), { ids: ["c", "d"], total: 5 });
    expect(query?.isComplete).toBe(true);
  });

  it("should keep a failed page's error until that page succeeds", () => {
    const queries = new Queries();
    const page = (offset: number) => ({ offset, limit: 2 });

    queries.start("/x.list", page(0));
    queries.resolve("/x.list", page(0), { ids: ["a", "b"], total: 5 });
    queries.start("/x.list", page(2));
    queries.start("/x.list", page(4));
    queries.reject("/x.list", page(2), new Error("failed"));
    queries.resolve("/x.list", page(4), { ids: ["e"], total: 5 });

    const result = queries.get("/x.list");
    expect(result.isComplete).toBe(false);
    expect(result.error?.message).toBe("failed");

    queries.start("/x.list", page(2));
    queries.resolve("/x.list", page(2), { ids: ["c", "d"], total: 5 });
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

    queries.start("/x.list");
    queries.resolve("/x.list", undefined, { ids: ["a"] });
    queries.start("/x.list");
    queries.reject("/x.list", undefined, new Error("Offline"));

    const query = queries.get("/x.list");
    expect(query?.status).toBe(QueryStatus.Loaded);
    expect(query?.error?.message).toBe("Offline");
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

    expect(stores.collections.listQuery().isSettled).toBe(false);

    post.mockResolvedValueOnce({
      data: [{ id: "active", name: "Active" }],
      pagination: { offset: 0, limit: 25, total: 1 },
    });
    await stores.collections.fetchAllIfNeeded();

    expect(stores.collections.listQuery().isComplete).toBe(true);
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
      stores.collections.fetchAllIfNeeded(),
      stores.collections.fetchAllIfNeeded(),
    ]);
    stores.collections.add({ id: "added", name: "Added" });
    await stores.collections.fetchAllIfNeeded();
    expect(post).toHaveBeenCalledTimes(1);

    stores.collections.clear();
    await stores.collections.fetchAllIfNeeded();
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("should track each named list fetch as its own query", async () => {
    post.mockResolvedValueOnce({
      data: [{ id: "8a0a8e4c-9fad-4b7a-9c4f-5d6e7f8091a2", title: "Recent" }],
      pagination: { offset: 0, limit: 25, total: 1 },
    });
    await stores.documents.fetchRecentlyUpdated({ limit: 25, offset: 0 });

    expect(stores.documents.fetchRecentlyUpdated.query?.().status).toBe(
      QueryStatus.Loaded
    );
    expect(stores.documents.fetchPopular.query?.().isSettled).toBe(false);
    expect(post).toHaveBeenCalledWith("/documents.list", {
      limit: 25,
      offset: 0,
    });
  });

  it("should fetch a first page only when it is not loaded or in flight", async () => {
    post.mockResolvedValueOnce({
      data: [{ id: "first", name: "First" }],
      pagination: { offset: 0, limit: 25, total: 1 },
    });

    await Promise.all([
      stores.collections.fetchPageIfNeeded(),
      stores.collections.fetchPageIfNeeded(),
    ]);
    await stores.collections.fetchPageIfNeeded();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("should record a failed request as settled", async () => {
    post.mockRejectedValueOnce(new Error("Failed"));
    await expect(stores.collections.fetchPage()).rejects.toThrow("Failed");

    const query = stores.collections.listQuery();
    expect(query?.status).toBe(QueryStatus.Error);
    expect(query?.isFetching).toBe(false);
  });
});
