import { type IncomingMessage, ServerResponse } from "node:http";
import net from "node:net";
import Koa from "koa";
import env from "@server/env";

/**
 * Normalize an IP address string for storage in audit columns.
 *
 * Handles common upstream-proxy artifacts that would otherwise fail
 * Sequelize's `isIP` validation: IPv4-mapped IPv6 prefixes, IPv6 zone
 * identifiers, and `X-Forwarded-For` chains. Returns `null` for any
 * value that is not a valid IPv4 or IPv6 address after normalization.
 *
 * @param value the raw IP string (e.g. from `ctx.request.ip`).
 * @returns a valid IP string, or `null`.
 */
export function normalizeIp(value: string | null | undefined): string | null {
  if (!value || typeof value !== "string") {
    return null;
  }

  let ip = value.split(",")[0]?.trim() ?? "";
  ip = ip.replace(/^::ffff:/i, "");
  const zoneIndex = ip.indexOf("%");
  if (zoneIndex !== -1) {
    ip = ip.slice(0, zoneIndex);
  }

  return net.isIP(ip) !== 0 ? ip : null;
}

/**
 * Resolves the client IP of a raw request, such as a websocket upgrade, using
 * the same proxy settings as ctx.request.ip in the web service.
 *
 * @param req the incoming request.
 * @returns the client IP address, if known.
 */
export function getRequestIp(req: IncomingMessage): string | undefined {
  // The proxy settings are only applied to the app in web.ts, which does not
  // run in a standalone websockets or collaboration process.
  const app = new Koa({
    proxy: env.isProduction && env.PROXY_HEADERS_TRUSTED,
    proxyIpHeader: env.PROXY_IP_HEADER,
    maxIpsCount: env.PROXY_MAX_IPS_COUNT,
  });
  return (
    app.createContext(req, new ServerResponse(req)).request.ip || undefined
  );
}
