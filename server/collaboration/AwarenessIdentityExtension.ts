import type { Extension, beforeHandleMessagePayload } from "@hocuspocus/server";
import { MessageType } from "@hocuspocus/server";
import {
  createDecoder,
  readVarString,
  readVarUint,
  readVarUint8Array,
} from "lib0/decoding";
import { AuthorizationFailed } from "@shared/collaboration/CloseEvents";
import Logger from "@server/logging/Logger";
import type { withContext } from "./types";

interface AwarenessUserField {
  id?: unknown;
}

interface AwarenessState {
  user?: AwarenessUserField;
}

/**
 * Enforces that awareness updates sent by a client are valid.
 *
 * Clients control their own awareness - the raw message is inspected before it
 * is applied so a forged state is never broadcast. When a violation is detected
 * the sending connection is closed.
 */
export default class AwarenessIdentityExtension implements Extension {
  async beforeHandleMessage({
    document,
    documentName,
    socketId,
    context,
    update,
  }: withContext<beforeHandleMessagePayload>) {
    // At runtime this is an ArrayBuffer or a Buffer, despite the Uint8Array type.
    const decoder = createDecoder(new Uint8Array(update));
    if (readVarUint(decoder) !== MessageType.Awareness) {
      return;
    }

    const authUser = context.user;
    if (!authUser) {
      return;
    }

    // For performance, this is kept low-level
    const payload = createDecoder(readVarUint8Array(decoder));
    const count = readVarUint(payload);

    for (let i = 0; i < count; i++) {
      const clientId = readVarUint(payload);
      const clock = readVarUint(payload);
      const encoded = readVarString(payload);

      // The provider echoes states it received from other clients. Awareness ignores these.
      if (this.isStale(document, clientId, clock, encoded)) {
        continue;
      }

      // Tabs of one user share states over BroadcastChannel and forward them.
      const ownerUserId = this.findClientOwnerUserId(document, clientId);
      if (ownerUserId !== undefined && ownerUserId !== authUser.id) {
        Logger.warn("Awareness update for foreign client, closing connection", {
          documentName,
          socketId,
          clientId,
          authenticatedUserId: authUser.id,
        });
        throw AuthorizationFailed;
      }

      if (encoded === "null") {
        continue;
      }

      const state: AwarenessState | null = JSON.parse(encoded);
      const claimedUser = state?.user;
      if (!claimedUser || claimedUser.id === authUser.id) {
        continue;
      }

      Logger.warn("Awareness identity mismatch, closing connection", {
        documentName,
        socketId,
        clientId,
        claimedUserId: JSON.stringify(claimedUser.id),
        authenticatedUserId: authUser.id,
      });
      throw AuthorizationFailed;
    }
  }

  // Mirrors the condition in y-protocols `applyAwarenessUpdate`.
  private isStale(
    document: beforeHandleMessagePayload["document"],
    clientId: number,
    clock: number,
    encoded: string
  ): boolean {
    const currClock = document.awareness.meta.get(clientId)?.clock ?? 0;
    if (clock !== currClock) {
      return clock < currClock;
    }
    return !(encoded === "null" && document.awareness.states.has(clientId));
  }

  private findClientOwnerUserId(
    document: beforeHandleMessagePayload["document"],
    clientId: number
  ): string | undefined {
    for (const entry of document.connections.values()) {
      if (entry.clients.has(clientId)) {
        const context: withContext<beforeHandleMessagePayload>["context"] =
          entry.connection.context;
        return context.user?.id;
      }
    }
    return undefined;
  }
}
