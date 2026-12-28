import { OutgoingMessage } from "@hocuspocus/server";
import type { beforeHandleMessagePayload } from "@hocuspocus/server";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { AuthorizationFailed } from "@shared/collaboration/CloseEvents";
import AwarenessIdentityExtension from "./AwarenessIdentityExtension";

describe("AwarenessIdentityExtension", () => {
  const extension = new AwarenessIdentityExtension();
  const documentName = "test";

  const encode = (
    clientId: number,
    state: Record<string, unknown> | null,
    clock = 1
  ) => {
    const awareness = new Awareness(new Y.Doc());
    if (state !== null) {
      awareness.states.set(clientId, state);
    }
    awareness.meta.set(clientId, { clock, lastUpdated: 0 });
    return new OutgoingMessage()
      .createAwarenessUpdateMessage(awareness, [clientId])
      .toUint8Array();
  };

  // Hocuspocus passes the raw websocket ArrayBuffer to the hook.
  const toArrayBuffer = (bytes: Uint8Array) => bytes.slice().buffer;

  const buildPayload = (
    socketId: string,
    userId: string,
    update: ArrayBuffer,
    connections: Array<{
      socketId: string;
      clients: number[];
      userId?: string;
    }>,
    awareness = new Awareness(new Y.Doc())
  ) => {
    const document = {
      name: documentName,
      awareness,
      connections: new Map(
        connections.map((c) => [
          c.socketId,
          {
            clients: new Set(c.clients),
            connection: {
              socketId: c.socketId,
              context: {
                user: {
                  id: c.userId ?? (c.socketId === socketId ? userId : "other"),
                },
              },
            },
          },
        ])
      ),
    };

    return {
      document,
      documentName,
      socketId,
      context: { user: { id: userId } },
      update,
    } as unknown as beforeHandleMessagePayload;
  };

  it("should allow a state that matches the authenticated user", async () => {
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(1, { user: { id: "user-1" } })),
      [{ socketId: "a", clients: [1] }]
    );
    await expect(
      extension.beforeHandleMessage(payload)
    ).resolves.toBeUndefined();
  });

  it("should allow a new client id that nobody owns yet", async () => {
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(7, { user: { id: "user-1" } })),
      [
        { socketId: "a", clients: [] },
        { socketId: "b", clients: [2] },
      ]
    );
    await expect(
      extension.beforeHandleMessage(payload)
    ).resolves.toBeUndefined();
  });

  it("should reject a state claiming another user id", async () => {
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(1, { user: { id: "user-2" } })),
      [{ socketId: "a", clients: [1] }]
    );
    await expect(extension.beforeHandleMessage(payload)).rejects.toBe(
      AuthorizationFailed
    );
  });

  it("should reject an update for a client id owned by another connection", async () => {
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(2, { user: { id: "user-1" } })),
      [
        { socketId: "a", clients: [1] },
        { socketId: "b", clients: [2] },
      ]
    );
    await expect(extension.beforeHandleMessage(payload)).rejects.toBe(
      AuthorizationFailed
    );
  });

  it("should allow an echo of a state that another connection already sent", async () => {
    const awareness = new Awareness(new Y.Doc());
    awareness.states.set(2, { user: { id: "user-2" } });
    awareness.meta.set(2, { clock: 3, lastUpdated: 0 });

    for (const clock of [2, 3]) {
      const payload = buildPayload(
        "a",
        "user-1",
        toArrayBuffer(encode(2, { user: { id: "user-2" } }, clock)),
        [
          { socketId: "a", clients: [1] },
          { socketId: "b", clients: [2] },
        ],
        awareness
      );
      await expect(
        extension.beforeHandleMessage(payload)
      ).resolves.toBeUndefined();
    }
  });

  it("should reject a newer state for a client id owned by another connection", async () => {
    const awareness = new Awareness(new Y.Doc());
    awareness.states.set(2, { user: { id: "user-2" } });
    awareness.meta.set(2, { clock: 3, lastUpdated: 0 });

    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(2, { user: { id: "user-2" } }, 4)),
      [
        { socketId: "a", clients: [1] },
        { socketId: "b", clients: [2] },
      ],
      awareness
    );
    await expect(extension.beforeHandleMessage(payload)).rejects.toBe(
      AuthorizationFailed
    );
  });

  it("should reject a removal at the current clock of a client id owned by another connection", async () => {
    const awareness = new Awareness(new Y.Doc());
    awareness.states.set(2, { user: { id: "user-2" } });
    awareness.meta.set(2, { clock: 1, lastUpdated: 0 });

    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(2, null)),
      [
        { socketId: "a", clients: [1] },
        { socketId: "b", clients: [2] },
      ],
      awareness
    );
    await expect(extension.beforeHandleMessage(payload)).rejects.toBe(
      AuthorizationFailed
    );
  });

  it("should reject a whitespace-padded removal of a client id owned by another user", async () => {
    const awareness = new Awareness(new Y.Doc());
    awareness.states.set(2, { user: { id: "user-2" } });
    awareness.meta.set(2, { clock: 1, lastUpdated: 0 });

    // clientId 2, clock 1, state " null "
    const entry = [1, 2, 1, 6, ...new TextEncoder().encode(" null ")];
    const update = new Uint8Array([1, entry.length, ...entry]);
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(update),
      [
        { socketId: "a", clients: [1] },
        { socketId: "b", clients: [2] },
      ],
      awareness
    );
    await expect(extension.beforeHandleMessage(payload)).rejects.toBe(
      AuthorizationFailed
    );
  });

  it("should allow a state of a client owned by another connection of the same user", async () => {
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(2, { user: { id: "user-1" } })),
      [
        { socketId: "a", clients: [1], userId: "user-1" },
        { socketId: "b", clients: [2], userId: "user-1" },
      ]
    );
    await expect(
      extension.beforeHandleMessage(payload)
    ).resolves.toBeUndefined();
  });

  it("should allow a removal of the connection's own client id", async () => {
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(1, null)),
      [
        { socketId: "a", clients: [1] },
        { socketId: "b", clients: [2] },
      ]
    );
    await expect(
      extension.beforeHandleMessage(payload)
    ).resolves.toBeUndefined();
  });

  it("should reject a removal of a client id owned by another connection", async () => {
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(encode(2, null)),
      [
        { socketId: "a", clients: [1] },
        { socketId: "b", clients: [2] },
      ]
    );
    await expect(extension.beforeHandleMessage(payload)).rejects.toBe(
      AuthorizationFailed
    );
  });

  it("should reject a forged state with a non-canonical message type", async () => {
    const update = encode(1, { user: { id: "user-2" } });
    const nonCanonical = new Uint8Array([0x81, 0x00, ...update.subarray(1)]);
    const payload = buildPayload("a", "user-1", nonCanonical.buffer, [
      { socketId: "a", clients: [1] },
    ]);
    await expect(extension.beforeHandleMessage(payload)).rejects.toBe(
      AuthorizationFailed
    );
  });

  it("should ignore non-awareness messages", async () => {
    const payload = buildPayload(
      "a",
      "user-1",
      toArrayBuffer(new Uint8Array([0, 0])),
      [{ socketId: "a", clients: [1] }]
    );
    await expect(
      extension.beforeHandleMessage(payload)
    ).resolves.toBeUndefined();
  });
});
