import type { IncomingMessage } from "node:http";
import type http from "node:http";
import type { Duplex } from "node:stream";
import { Redis } from "@hocuspocus/extension-redis";
import { Throttle } from "@hocuspocus/extension-throttle";
import { Server } from "@hocuspocus/server";
import type Koa from "koa";
import WebSocket from "ws";
import { DocumentValidation } from "@shared/validations";
import { APIUpdateExtension } from "@server/collaboration/APIUpdateExtension";
import { ConnectionLimitExtension } from "@server/collaboration/ConnectionLimitExtension";
import { SessionExtension } from "@server/collaboration/SessionExtension";
import { ViewsExtension } from "@server/collaboration/ViewsExtension";
import env from "@server/env";
import Logger from "@server/logging/Logger";
import { rejectUpgrade } from "@server/onupgrade";
import { getRequestIp } from "@server/utils/ip";
import RedisAdapter from "@server/storage/redis";
import { ShutdownHelper, ShutdownOrder } from "@server/utils/ShutdownHelper";
import AuthenticationExtension from "../collaboration/AuthenticationExtension";
import AwarenessIdentityExtension from "../collaboration/AwarenessIdentityExtension";
import { EditorVersionExtension } from "../collaboration/EditorVersionExtension";
import { MessageQueueLimitExtension } from "../collaboration/MessageQueueLimitExtension";
import LoggerExtension from "../collaboration/LoggerExtension";
import MetricsExtension from "../collaboration/MetricsExtension";
import PersistenceExtension from "../collaboration/PersistenceExtension";

export default function init(
  app: Koa,
  server: http.Server,
  serviceNames: string[]
) {
  const path = "/collaboration";
  const wss = new WebSocket.Server({
    noServer: true,
    maxPayload: DocumentValidation.maxStateLength,
  });

  // Handle WebSocket server errors to prevent crashes when maxPayload is exceeded
  wss.on("error", (error) => {
    if (error?.message?.includes("Max payload size exceeded")) {
      Logger.warn("WebSocket server error", { message: error.message });
      return;
    }
    Logger.error("WebSocket server error", error);
  });

  const messageQueueLimit = new MessageQueueLimitExtension();
  const hocuspocus = Server.configure({
    debounce: 3000,
    timeout: 30000,
    maxDebounce: 10000,
    extensions: [
      ...(env.REDIS_COLLABORATION_URL
        ? [
            new Redis({
              redis: RedisAdapter.collaborationClient,
            }),
          ]
        : []),
      messageQueueLimit,
      new Throttle({
        throttle: env.RATE_LIMITER_COLLABORATION_REQUESTS,
        consideredSeconds: env.RATE_LIMITER_DURATION_WINDOW,
        // Ban time is defined in minutes
        banTime: 5,
      }),
      new ConnectionLimitExtension(),
      new EditorVersionExtension(),
      new AuthenticationExtension(app),
      new AwarenessIdentityExtension(),
      new PersistenceExtension(),
      new SessionExtension(),
      new APIUpdateExtension(),
      new ViewsExtension(),
      new LoggerExtension(),
      new MetricsExtension(),
    ],
  });

  server.on(
    "upgrade",
    function (req: IncomingMessage, socket: Duplex, head: Buffer) {
      if (req.url?.startsWith(path)) {
        // parse document id and close connection if not present in request
        const documentId = new URL(req.url, "http://localhost").pathname
          .replace(path, "")
          .split("/")
          .pop();

        if (documentId) {
          wss.handleUpgrade(req, socket, head, (client) => {
            // Handle websocket connection errors as soon as the client is upgraded
            client.on("error", (error) => {
              if (error?.message?.includes("Max payload size exceeded")) {
                Logger.warn("Websocket error", {
                  message: error.message,
                  documentId,
                });
                return;
              }
              Logger.error(
                `Websocket error`,
                error,
                {
                  documentId,
                },
                req
              );
            });

            // The Throttle extension reads this header first, so set it to the
            // IP that Koa resolves with the proxy settings.
            req.headers["x-real-ip"] = getRequestIp(app, req);

            messageQueueLimit.track(client, req);
            hocuspocus.handleConnection(client, req, documentId);
          });
          return;
        }
      }

      if (
        req.url?.startsWith("/realtime") &&
        serviceNames.includes("websockets")
      ) {
        // Nothing to do, the websockets service will handle this request
        return;
      }

      // If the collaboration service is running it will close the connection
      rejectUpgrade(socket);
    }
  );

  ShutdownHelper.add("collaboration", ShutdownOrder.normal, () =>
    hocuspocus.destroy()
  );
}
