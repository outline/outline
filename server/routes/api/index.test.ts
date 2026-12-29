import zlib from "node:zlib";
import { getTestServer } from "@server/test/support";

const server = getTestServer();

describe("POST unknown endpoint", () => {
  it("should be not found", async () => {
    const res = await server.post("/api/blah");
    expect(res.status).toEqual(404);
  });
});

describe("GET unknown endpoint", () => {
  it("should be not found", async () => {
    const res = await server.get("/api/blah");
    expect(res.status).toEqual(404);
  });
});

describe("PATCH unknown endpoint", () => {
  it("should be method not allowed", async () => {
    const res = await server.patch("/api/blah");
    expect(res.status).toEqual(405);
  });
});

describe("unauthenticated request", () => {
  it("should include a Bearer challenge", async () => {
    const res = await server.post("/api/auth.info");
    expect(res.status).toEqual(401);
    expect(res.headers.get("www-authenticate")).toEqual("Bearer");
  });
});

describe("unreadable request body", () => {
  it("should return an error code for malformed JSON", async () => {
    const res = await server.post("/api/documents.list", {
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    });
    const body = await res.json();
    expect(res.status).toEqual(400);
    expect(body.error).toEqual("invalid_request");
    expect(body.message).toContain("JSON");
  });

  it("should return an error code for a body that is too large", async () => {
    // Compressed, so that the server reads the whole upload before it responds.
    const res = await server.post("/api/documents.list", {
      headers: {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
      },
      body: zlib.gzipSync(JSON.stringify({ query: "a".repeat(6_000_000) })),
    });
    const body = await res.json();
    expect(res.status).toEqual(413);
    expect(body.error).toEqual("payload_too_large");
    expect(body.message).toEqual("request entity too large");
  });
});
