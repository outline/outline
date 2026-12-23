import { ServerResponse } from "node:http";
import type { IncomingMessage } from "node:http";
import net from "node:net";
import type Koa from "koa";

/**
 * Get the client IP of a raw request, such as a websocket upgrade request,
 * with the same proxy settings that Koa uses for `ctx.ip`.
 *
 * @param app the Koa app that holds the proxy settings.
 * @param req the incoming request.
 * @returns the client IP address.
 */
export function getRequestIp(app: Koa, req: IncomingMessage): string {
  return app.createContext(req, new ServerResponse(req)).ip;
}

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
