import { buildUser } from "@server/test/factories";
import { getTestServer } from "@server/test/support";
import type { AppContext } from "@server/types";
import { paginateQuery } from "./pagination";

const server = getTestServer();

describe("#pagination", () => {
  it("should allow offset and limit", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.list", user, {
      body: {
        limit: 1,
        offset: 1,
      },
    });
    expect(res.status).toEqual(200);
  });

  it("should not allow negative limit", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.list", user, {
      body: {
        limit: -1,
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should not allow non-integer limit", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.list", user, {
      body: {
        limit: "blah",
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should not allow negative offset", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.list", user, {
      body: {
        offset: -1,
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should not allow non-integer offset", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.list", user, {
      body: {
        offset: "blah",
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should parse limit and offset as decimal integers", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.list", user, {
      body: {
        limit: "1e2",
        offset: "2.9",
      },
    });
    const body = await res.json();
    expect(res.status).toEqual(200);
    expect(body.pagination.limit).toEqual(1);
    expect(body.pagination.offset).toEqual(2);
  });

  it("should not allow hexadecimal limit", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.list", user, {
      body: {
        limit: "0x10",
      },
    });
    expect(res.status).toEqual(400);
  });

  it("should not allow non-numeric limit types", async () => {
    const user = await buildUser();
    const res = await server.post("/api/users.list", user, {
      body: {
        limit: true,
      },
    });
    expect(res.status).toEqual(400);
  });
});

describe("paginateQuery", () => {
  const rows = [1, 2, 3];
  const find = async ({ offset, limit }: { offset: number; limit: number }) =>
    rows.slice(offset, offset + limit);

  const buildContext = (offset: number, limit: number) =>
    ({
      headers: {},
      state: { pagination: { offset, limit, nextPath: "" } },
    }) as unknown as AppContext;

  it("should return the exact total when count is provided", async () => {
    const { results, pagination } = await paginateQuery(
      buildContext(0, 1),
      find,
      async () => rows.length
    );
    expect(results).toEqual([1]);
    expect(pagination.total).toEqual(3);
  });

  it("should indicate a next page when count is omitted", async () => {
    const { results, pagination } = await paginateQuery(
      buildContext(0, 1),
      find
    );
    expect(results).toEqual([1]);
    expect(pagination.total).toEqual(2);
  });

  it("should return the exact total on the last page when count is omitted", async () => {
    const { results, pagination } = await paginateQuery(
      buildContext(1, 2),
      find
    );
    expect(results).toEqual([2, 3]);
    expect(pagination.total).toEqual(3);
  });
});
