import type { IncomingMessage } from "node:http";
import type http from "node:http";
import type { Duplex } from "node:stream";
import { createAdapter } from "@socket.io/redis-adapter";
import cookie from "cookie";
import type Koa from "koa";
import IO from "socket.io";
import { errToId, errToString, toError } from "@shared/utils/error";
import env from "@server/env";
import { AuthenticationError } from "@server/errors";
import Logger from "@server/logging/Logger";
import Metrics from "@server/logging/Metrics";
import * as Tracing from "@server/logging/tracer";
import { traceFunction } from "@server/logging/tracing";
import type { User } from "@server/models";
import { rejectUpgrade } from "@server/onupgrade";
import { isDatabaseUnavailableError } from "@server/storage/database";
import Redis from "@server/storage/redis";
import { ShutdownHelper, ShutdownOrder } from "@server/utils/ShutdownHelper";
import { assertAccessAllowed } from "@server/policies/accessGuard";
import { getRequestIp } from "@server/utils/ip";
import { getUserForJWT } from "@server/utils/jwt";
import { AccessSource } from "@server/utils/PluginManager";
import { websocketQueue } from "../queues";
import WebsocketsProcessor from "../queues/processors/WebsocketsProcessor";

/** The longest setTimeout delay, a longer session reconnects early and is checked again. */
const MaxTimeout = 2 ** 31 - 1;

export type SocketWithAuth = IO.Socket & {
  client: IO.Socket["client"] & {
    auth?: { userId: string; teamId: string };
  };
};

/**
 * Authenticate the socket with the given token, returning the user model and
 * session expiry, and attaching lightweight auth identifiers for the lifetime
 * of the connection.
 *
 * @param app the Koa app that holds the proxy settings.
 * @param socket the connecting socket.
 * @returns the authenticated user and the session expiry.
 * @throws AuthenticationError if the token is missing or invalid.
 * @throws AccessRestrictedError if an access guard denies access.
 */
export async function authenticate(
  app: Koa,
  socket: SocketWithAuth
): Promise<{ user: User; expiresAt?: Date }> {
  const cookies = socket.request.headers.cookie
    ? cookie.parse(socket.request.headers.cookie)
    : {};
  const { accessToken } = cookies;

  if (!accessToken) {
    throw AuthenticationError("No access token");
  }

  const { user, expiresAt } = await getUserForJWT(accessToken);
  await assertAccessAllowed({
    team: user.team,
    user,
    ip: getRequestIp(app, socket.request) || undefined,
    source: AccessSource.Websockets,
  });
  socket.client.auth = { userId: user.id, teamId: user.teamId };
  return { user, expiresAt };
}

export default function init(
  app: Koa,
  server: http.Server,
  serviceNames: string[]
) {
  const path = "/realtime";

  // Websockets for events and non-collaborative documents
  const io = new IO.Server(server, {
    path,
    serveClient: false,
    cookie: false,
    pingInterval: 15000,
    pingTimeout: 30000,
    cors: {
      // Included for completeness, though CORS does not apply to websocket transport.
      origin: env.isCloudHosted ? "*" : env.URL,
      methods: ["GET", "POST"],
    },
  });

  // Remove the upgrade handler that we just added when registering the IO engine
  // And re-add it with a check to only handle the realtime path, this allows
  // collaboration websockets to exist in the same process as engine.io.
  const listeners = server.listeners("upgrade");
  const ioHandleUpgrade = listeners.pop();

  if (ioHandleUpgrade) {
    server.removeListener(
      "upgrade",
      ioHandleUpgrade as (...args: unknown[]) => void
    );
  }

  server.on(
    "upgrade",
    function (req: IncomingMessage, socket: Duplex, head: Buffer) {
      if (req.url?.startsWith(path) && ioHandleUpgrade) {
        // For on-premise deployments, ensure the websocket origin matches the deployed URL.
        // In cloud-hosted we support any origin for custom domains.
        if (
          !env.isCloudHosted &&
          (!req.headers.origin || !env.URL.startsWith(req.headers.origin))
        ) {
          rejectUpgrade(socket);
          return;
        }

        ioHandleUpgrade(req, socket, head);
        return;
      }

      if (serviceNames.includes("collaboration")) {
        // Nothing to do, the collaboration service will handle this request
        return;
      }

      // If the collaboration service isn't running then we need to close the connection
      rejectUpgrade(socket);
    }
  );

  ShutdownHelper.add("websockets", ShutdownOrder.normal, async () => {
    // Close the clients of this process only, upgraded sockets are not closed
    // by the HTTP server.
    io.engine.close();
    Metrics.gaugePerInstance("websockets.count", 0);
  });

  io.adapter(createAdapter(Redis.defaultClient, Redis.defaultSubscriber));

  io.on("connection", async (socket: SocketWithAuth) => {
    Metrics.increment("websockets.connected");
    Metrics.gaugePerInstance("websockets.count", io.engine.clientsCount);

    // If the socket didn't authenticate after connection, close the transport
    // without a disconnect packet so the client reconnects.
    const authTimeout = setTimeout(function () {
      if (!socket.client.auth) {
        Logger.debug("websockets", `Disconnecting socket ${socket.id}`);
        socket.conn.close();
      }
    }, 1000);
    let expiryTimeout: NodeJS.Timeout | undefined;

    socket.on("disconnect", async () => {
      Metrics.increment("websockets.disconnected");
      Metrics.gaugePerInstance("websockets.count", io.engine.clientsCount);

      // Cancel the pending auth timeout, now we're disconnected
      clearTimeout(authTimeout);
      clearTimeout(expiryTimeout);

      // Release the connection's auth reference so it isn't retained
      socket.client.auth = undefined;
    });

    try {
      const { user, expiresAt } = await authenticate(app, socket);
      Logger.debug("websockets", `Authenticated socket ${socket.id}`);

      // Close the transport when the session expires so the client reconnects
      // and authenticates again.
      if (expiresAt && socket.connected) {
        expiryTimeout = setTimeout(
          () => socket.conn.close(),
          Math.min(expiresAt.getTime() - Date.now(), MaxTimeout)
        );
      }

      socket.emit("authenticated", true);
      void authenticated(io, socket, user).catch((err) => {
        Logger.error(
          "Failed to join rooms for authenticated socket",
          toError(err),
          {
            socketId: socket.id,
            userId: user.id,
          }
        );

        // The socket receives no events without its rooms, disconnect so that
        // the client reconnects and tries again.
        socket.disconnect();
      });
    } catch (err) {
      // Close the transport without a disconnect packet so the client reconnects.
      if (isDatabaseUnavailableError(err)) {
        Metrics.increment("database.unavailable", { source: "websockets" });
        socket.conn.close();
        return;
      }

      const message = errToString(err);
      Logger.debug("websockets", `Authentication error socket ${socket.id}`, {
        error: message,
      });
      socket.emit("unauthorized", { message, id: errToId(err) }, function () {
        socket.disconnect();
      });
    }
  });

  // Handle events from event queue that should be sent to the clients down ws
  const websockets = new WebsocketsProcessor();
  websocketQueue()
    .process(
      traceFunction({
        serviceName: "websockets",
        spanName: "process",
        isRoot: true,
      })(async function (job) {
        const event = job.data;

        Tracing.setResource(`Processor.WebsocketsProcessor`);

        websockets.perform(event, io).catch((error) => {
          Logger.error("Error processing websocket event", error, {
            event,
          });
        });
      })
    )
    .catch((err) => {
      Logger.fatal("Error starting websocketQueue", err);
    });
}

async function authenticated(
  io: IO.Server,
  socket: SocketWithAuth,
  user: User
) {
  // the rooms associated with the current team
  // and user so we can send authenticated events
  const rooms = [`team-${user.teamId}`, `user-${user.id}`];

  // the room of non-guest team members, who have access to all
  // team-visible collections, and the room of guests to exclude them.
  if (user.isGuest) {
    rooms.push(`team-${user.teamId}.guests`);
  } else {
    rooms.push(`team-${user.teamId}.members`);
  }

  // the rooms associated with collections and groups this user
  // has access to on connection.
  const [collectionIds, groupIds] = await Promise.all([
    // oxlint-disable-next-line access/no-direct-collection-ids -- Room joins check collection access, not document access.
    user.collectionIds(),
    user.groupIds(),
  ]);

  collectionIds.forEach((colId) => rooms.push(`collection-${colId}`));
  groupIds.forEach((groupId) => rooms.push(`group-${groupId}`));

  // join all of the rooms at once
  await socket.join(rooms);
}
