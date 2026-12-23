import type { IncomingMessage } from "node:http";
import type { Extension, connectedPayload } from "@hocuspocus/server";
import type WebSocket from "ws";
import { DocumentValidation } from "@shared/validations";
import Logger from "@server/logging/Logger";

/**
 * Hocuspocus queues every message that a socket sends before its connection
 * is set up, without a limit. This extension terminates sockets that send
 * too much data or too many messages in that time.
 */
export class MessageQueueLimitExtension implements Extension {
  /** The maximum bytes a socket can send before its connection is set up. */
  public static maxBytes = DocumentValidation.maxStateLength;

  /** The maximum messages a socket can send before its connection is set up. */
  public static maxMessages = 1000;

  private stopTracking = new WeakMap<IncomingMessage, () => void>();

  /**
   * Count the messages that a socket sends until its connection is set up.
   * Must be called before the socket is given to Hocuspocus.
   *
   * @param client the websocket.
   * @param request the upgrade request of the websocket.
   */
  public track(client: WebSocket, request: IncomingMessage) {
    let bytes = 0;
    let messages = 0;

    const handleMessage = (data: WebSocket.Data) => {
      // Hocuspocus switches from nodebuffer to arraybuffer before it replays
      // queued messages. The connected hook runs after the replay.
      if (client.binaryType === "arraybuffer") {
        return;
      }

      bytes += Array.isArray(data)
        ? data.reduce((sum, chunk) => sum + chunk.byteLength, 0)
        : Buffer.byteLength(data);
      messages += 1;

      if (
        bytes > MessageQueueLimitExtension.maxBytes ||
        messages > MessageQueueLimitExtension.maxMessages
      ) {
        Logger.warn("Terminating collaboration socket before connection", {
          bytes,
          messages,
          url: request.url,
        });
        client.off("message", handleMessage);
        client.terminate();
      }
    };

    client.on("message", handleMessage);
    this.stopTracking.set(request, () => client.off("message", handleMessage));
  }

  /**
   * Stop counting once the connection is set up, Hocuspocus no longer queues
   * messages after this.
   *
   * @param data the connected payload.
   * @returns a promise that resolves when done.
   */
  async connected({ request }: connectedPayload) {
    this.stopTracking.get(request)?.();
    this.stopTracking.delete(request);
  }
}
