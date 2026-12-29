import type { HocuspocusProvider } from "@hocuspocus/provider";
import { isEqual } from "es-toolkit/compat";
import { Plugin } from "prosemirror-state";
import {
  ySyncPlugin,
  ySyncPluginKey,
  yCursorPlugin,
  yUndoPluginKey,
} from "y-prosemirror";
import * as Y from "yjs";
import Extension from "@shared/editor/lib/Extension";
import type { MultiplayerOperations } from "@shared/editor/lib/multiplayer";
import {
  isRemoteTransaction,
  multiplayerPluginKey,
} from "@shared/editor/lib/multiplayer";
import { EditorStyleHelper } from "@shared/editor/styles/EditorStyleHelper";
import { Second } from "@shared/utils/time";

type UserAwareness = {
  user?: {
    id: string;
  };
  anchor: object;
  head: object;
};

/**
 * Options for the Multiplayer extension.
 */
type MultiplayerOptions = {
  /** The local user, used for cursor presence and the persistent user/client mapping. */
  user: { id: string; color: string };
  /** The Hocuspocus provider used for awareness and document sync. */
  provider: HocuspocusProvider;
  /** The shared Yjs document this editor is bound to. */
  document: Y.Doc;
};

export default class Multiplayer extends Extension<MultiplayerOptions> {
  get name() {
    return "multiplayer";
  }

  get allowInReadOnly() {
    return true;
  }

  get plugins() {
    const { user, provider, document: doc } = this.options;
    const type = doc.get("default", Y.XmlFragment);

    // Map the client to the user on the first local change.
    const assignUser = (tr: Y.Transaction) => {
      // The first insertion already added the client ID to the current state.
      if (!tr.local || !tr.changed.size || tr.beforeState.has(doc.clientID)) {
        return;
      }
      doc.off("afterTransaction", assignUser);

      // Yjs would include writes made here in both the current update and
      // their own updates. The server only echoes the first copy.
      doc.once("afterAllTransactions", () => {
        const permanentUserData = new Y.PermanentUserData(doc);
        permanentUserData.setUserMapping(doc, doc.clientID, user.id);
      });
    };

    const userAwarenessCache = new Map<
      string,
      { aw: UserAwareness; changedAt: Date }
    >();

    // The opacity of a remote user's selection.
    const selectionOpacity = 70;

    // The time in milliseconds after which a remote user's selection will be hidden.
    const selectionTimeout = 10 * Second.ms;

    // We're hijacking this method to store the last time a user's awareness changed as a side
    // effect, and otherwise behaving as the default.
    const awarenessStateFilter = (
      currentClientId: number,
      userClientId: number,
      aw: UserAwareness
    ) => {
      if (currentClientId === userClientId) {
        return false;
      }

      const userId = aw.user?.id;
      const cached = userId ? userAwarenessCache.get(userId) : undefined;
      if (!cached || !isEqual(cached?.aw, aw)) {
        if (userId) {
          userAwarenessCache.set(userId, { aw, changedAt: new Date() });
        }
      }

      return true;
    };

    // Override the default selection builder to add a background color to the selection
    // only if the user's awareness has changed recently – this stops selections from lingering.
    const selectionBuilder = (u: { id: string; color: string }) => {
      const cached = userAwarenessCache.get(u.id);
      const opacity =
        !cached || cached?.changedAt > new Date(Date.now() - selectionTimeout)
          ? selectionOpacity
          : 0;

      return {
        style: `background-color: ${u.color}${opacity}`,
        class: EditorStyleHelper.multiplayerSelection,
      };
    };

    provider.setAwarenessField("user", user);

    // only once an actual change has been made do we add the userId <> clientId
    // mapping, this avoids stored mappings for clients that never made a change
    doc.on("afterTransaction", assignUser);

    const multiplayer: MultiplayerOperations = {
      isRemoteTransaction: (tr) => {
        const meta = tr.getMeta(ySyncPluginKey);

        // This logic seems to be flipped? But it's correct.
        return !!meta?.isChangeOrigin;
      },
      stopCapturing: (state) => {
        yUndoPluginKey.getState(state)?.undoManager?.stopCapturing();
      },
    };

    return [
      ySyncPlugin(type),
      yCursorPlugin(provider.awareness, {
        awarenessStateFilter,
        selectionBuilder,
      }),
      // Facade plugin that exposes the collaboration operations to shared
      // code without a static dependency on the collaboration libraries.
      new Plugin({
        key: multiplayerPluginKey,
        multiplayer,
        props: {
          handleScrollToSelection: (view) =>
            isRemoteTransaction(view.state.tr, view.state),
        },
      }),
    ];
  }
}
