import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { connectedPayload } from "@hocuspocus/server";
import { Hocuspocus, OutgoingMessage } from "@hocuspocus/server";
import WebSocket from "ws";
import { MessageQueueLimitExtension } from "./MessageQueueLimitExtension";

describe("MessageQueueLimitExtension", () => {
  let wss: WebSocket.Server;
  let extension: MessageQueueLimitExtension;
  let request: IncomingMessage;

  beforeEach(async () => {
    extension = new MessageQueueLimitExtension();
    wss = new WebSocket.Server({ port: 0 });
    wss.on("connection", (client, req) => {
      request = req;
      extension.track(client, req);
    });
    await new Promise((resolve) => wss.once("listening", resolve));
  });

  afterEach(() => {
    wss.close();
  });

  const connect = async () => {
    const { port } = wss.address() as AddressInfo;
    const ws = new WebSocket(`ws://localhost:${port}`);
    await new Promise((resolve) => ws.once("open", resolve));
    return ws;
  };

  const sendAll = (ws: WebSocket, data: Buffer, count: number) =>
    Promise.all(
      Array.from(
        { length: count },
        () => new Promise((resolve) => ws.send(data, resolve))
      )
    );

  const waitForClose = (ws: WebSocket) =>
    new Promise((resolve) => ws.once("close", resolve));

  it("terminates a socket that sends too many bytes", async () => {
    const ws = await connect();
    const closed = waitForClose(ws);
    await sendAll(ws, Buffer.alloc(1024 * 1024), 2);
    await closed;
  });

  it("counts UTF-8 bytes across text and binary messages", async () => {
    const ws = await connect();
    const closed = waitForClose(ws);
    ws.send("é");
    ws.send(Buffer.alloc(MessageQueueLimitExtension.maxBytes - 1));
    await closed;
  });

  it("counts a message only once when Hocuspocus replays it", async () => {
    const ws = await connect();
    const [client] = wss.clients;
    const message = new OutgoingMessage()
      .writeStateless("x".repeat(1024 * 1024))
      .toUint8Array();

    await new Promise<void>((resolve) => {
      const server = new Hocuspocus({
        extensions: [extension],
        connected: async () => resolve(),
      });
      server.handleConnection(client, request, "test");

      // Queue the message before the asynchronous connection hooks run.
      client.emit("message", Buffer.from(message));
    });

    expect(client.readyState).toBe(WebSocket.OPEN);
    ws.close();
  });

  it("terminates a socket that sends too many messages", async () => {
    const ws = await connect();
    const closed = waitForClose(ws);
    await sendAll(
      ws,
      Buffer.alloc(1),
      MessageQueueLimitExtension.maxMessages + 1
    );
    await closed;
  });

  it("stops counting once the connection is set up", async () => {
    const ws = await connect();
    await sendAll(ws, Buffer.alloc(1024 * 1024), 1);
    await extension.connected({ request } as connectedPayload);
    await sendAll(ws, Buffer.alloc(1024 * 1024), 2);

    // Wait for a reply to show the server read every message.
    const [client] = wss.clients;
    client.send("ok");
    await new Promise((resolve) => ws.once("message", resolve));
    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.close();
  });
});
