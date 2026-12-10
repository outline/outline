import type { NodeAnchor } from "@shared/utils/ProsemirrorHelper";
import { ProsemirrorHelper } from "@shared/utils/ProsemirrorHelper";
import copy from "copy-to-clipboard";
import { t } from "i18next";
import type { Node } from "prosemirror-model";
import type { EditorState, Transaction } from "prosemirror-state";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { removeUrlFragment, removeUrlPathSuffix } from "../../utils/urls";
import { changedDescendants } from "../lib/changedDescendants";
import { isRemoteTransaction } from "../lib/multiplayer";
import { EditorStyleHelper } from "../styles/EditorStyleHelper";
import type { EditorNotice } from "../types";

/** Maintains heading and comment anchors as the document changes. */
export class AnchorPlugin extends Plugin {
  constructor(private readonly onNotice?: EditorNotice) {
    super({
      state: {
        init: (_, state: EditorState) => ({
          decorations: this.createDecorations(state),
        }),
        apply: (tr, pluginState, _oldState, newState) => {
          if (!tr.docChanged) {
            return pluginState;
          }

          if (
            isRemoteTransaction(tr, newState) ||
            this.hasAnchorableChange(tr)
          ) {
            return { decorations: this.createDecorations(newState) };
          }

          return {
            decorations: pluginState.decorations.map(tr.mapping, tr.doc),
          };
        },
      },
      props: {
        decorations: (state) => {
          const pluginState = this.getState(state);
          return pluginState ? pluginState.decorations : null;
        },
      },
    });
  }

  private isAnchorable(node: Node): boolean {
    return (
      node.type.name === "heading" ||
      (Array.isArray(node.attrs.marks) &&
        node.attrs.marks.some(
          (mark: { type: string; attrs?: { id?: string } }) =>
            mark.type === "comment" && mark.attrs?.id
        ))
    );
  }

  /**
   * Check if the transaction changed any heading or image-with-comment-mark
   * nodes by comparing changed descendants in both directions.
   */
  private hasAnchorableChange(tr: Transaction): boolean {
    let found = false;
    const check = (node: Node) => {
      if (!found && this.isAnchorable(node)) {
        found = true;
      }
    };

    changedDescendants(tr.before, tr.doc, 0, check);
    if (!found) {
      changedDescendants(tr.doc, tr.before, 0, check);
    }
    return found;
  }

  private createAnchorElement(anchor: NodeAnchor): HTMLElement {
    if (anchor.className.includes(EditorStyleHelper.headingPositionAnchor)) {
      const button = document.createElement("button");
      button.id = anchor.id;
      button.type = "button";
      button.contentEditable = "false";
      button.innerText = "#";
      button.className = `${anchor.className} heading-anchor heading-copy-anchor`;
      button.setAttribute("aria-label", "Copy link to heading");
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        this.handleCopyLink(button.id);
      });
      return button;
    }

    const anchorElement = document.createElement("a");
    anchorElement.id = anchor.id;
    anchorElement.className = anchor.className;
    return anchorElement;
  }

  private handleCopyLink(anchorId: string) {
    const normalizedUrl = removeUrlPathSuffix(
      removeUrlFragment(window.location.href),
      "/edit"
    );
    try {
      copy(`${normalizedUrl}#${anchorId}`);
      this.onNotice?.(t("Link copied to clipboard"));
    } catch (_err) {
      this.onNotice?.(t("Sorry, the link could not be copied"), "error");
    }
  }

  private createAnchorDecoration(anchor: NodeAnchor) {
    return Decoration.widget(
      anchor.pos,
      () => this.createAnchorElement(anchor),
      { side: -1, key: anchor.id }
    );
  }

  private createDecorations(state: EditorState) {
    const anchors = ProsemirrorHelper.getAnchors(state.doc);
    return DecorationSet.create(
      state.doc,
      anchors.map((anchor) => this.createAnchorDecoration(anchor))
    );
  }
}

export const anchorPlugin = (onNotice?: EditorNotice) =>
  new AnchorPlugin(onNotice);
