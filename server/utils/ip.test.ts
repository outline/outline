import { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import env from "@server/env";
import { getRequestIp, normalizeIp } from "./ip";

describe("normalizeIp", () => {
  it("returns null for nullish or empty input", () => {
    expect(normalizeIp(null)).toBeNull();
    expect(normalizeIp(undefined)).toBeNull();
    expect(normalizeIp("")).toBeNull();
    expect(normalizeIp("   ")).toBeNull();
  });

  it("returns valid IPv4 unchanged", () => {
    expect(normalizeIp("192.168.1.1")).toBe("192.168.1.1");
  });

  it("returns valid IPv6 unchanged", () => {
    expect(normalizeIp("2001:db8::1")).toBe("2001:db8::1");
  });

  it("strips ::ffff: IPv4-mapped IPv6 prefix", () => {
    expect(normalizeIp("::ffff:127.0.0.1")).toBe("127.0.0.1");
  });

  it("strips IPv6 zone identifier", () => {
    expect(normalizeIp("fe80::1%eth0")).toBe("fe80::1");
  });

  it("takes the first entry from an X-Forwarded-For chain", () => {
    expect(normalizeIp("203.0.113.1, 70.41.3.18, 150.172.238.178")).toBe(
      "203.0.113.1"
    );
  });

  it("returns null for non-IP values", () => {
    expect(normalizeIp("unknown")).toBeNull();
    expect(normalizeIp("not-an-ip")).toBeNull();
    expect(normalizeIp("999.999.999.999")).toBeNull();
  });
});

describe("getRequestIp", () => {
  const original = {
    PROXY_HEADERS_TRUSTED: env.PROXY_HEADERS_TRUSTED,
    PROXY_IP_HEADER: env.PROXY_IP_HEADER,
    PROXY_MAX_IPS_COUNT: env.PROXY_MAX_IPS_COUNT,
  };

  const buildRequest = (headers: Record<string, string>) => {
    const socket = new Socket();
    Object.defineProperty(socket, "remoteAddress", { value: "10.0.0.1" });
    const req = new IncomingMessage(socket);
    req.headers = headers;
    return req;
  };

  beforeEach(() => {
    vi.spyOn(env, "isProduction", "get").mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.assign(env, original);
  });

  it("ignores a forged leftmost forwarded entry", () => {
    env.PROXY_HEADERS_TRUSTED = true;
    env.PROXY_MAX_IPS_COUNT = 1;
    const req = buildRequest({
      "x-forwarded-for": "198.51.100.1, 203.0.113.1",
    });
    expect(getRequestIp(req)).toBe("203.0.113.1");
  });

  it("returns the socket address when the proxy is untrusted", () => {
    env.PROXY_HEADERS_TRUSTED = false;
    const req = buildRequest({ "x-forwarded-for": "203.0.113.1" });
    expect(getRequestIp(req)).toBe("10.0.0.1");
  });

  it("honors the configured proxy IP header", () => {
    env.PROXY_HEADERS_TRUSTED = true;
    env.PROXY_IP_HEADER = "x-real-ip";
    const req = buildRequest({
      "x-forwarded-for": "198.51.100.1",
      "x-real-ip": "203.0.113.1",
    });
    expect(getRequestIp(req)).toBe("203.0.113.1");
  });
});
