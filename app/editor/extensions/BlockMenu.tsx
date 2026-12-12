import { t } from "i18next";
import { action } from "mobx";
import { PlusIcon } from "outline-icons";
import type { Node } from "prosemirror-model";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { createRoot } from "react-dom/client";
import type { WidgetProps } from "@shared/editor/lib/Extension";
import { PlaceholderPlugin } from "@shared/editor/plugins/PlaceholderPlugin";
import { findParentNode } from "@shared/editor/queries/findParentNode";
import Suggestion from "~/editor/extensions/Suggestion";
import BlockMenu from "../components/BlockMenu";

export default class BlockMenuExtension extends Suggestion {
  get defaultOptions() {
    return {
      trigger: "/",
      allowSpaces: false,
      requireSearchTerm: false,
      enabledInCode: false,
      enabledInMarks: false,
    };
  }

  get name() {
    return "block-menu";
  }

  get plugins() {
    const insertText = `${t("Type '/' to insert")}…`;
    const filterText = `  ${t("Keep typing to filter")}…`;

    const button = document.createElement("button");
    button.className = "block-menu-trigger";
    button.type = "button";
    createRoot(button).render(<PlusIcon />);

    return [
      ...super.plugins,
      new Plugin({
        props: {
          decorations: (state) => {
            const parent = findParentNode(
              (node) => node.type.name === "paragraph"
            )(state.selection);

            if (!parent) {
              return;
            }

            const isTopLevel = state.selection.$from.depth === 1;
            if (!isTopLevel) {
              return;
            }

            const decorations: Decoration[] = [];
            const isEmptyNode = parent && parent.node.content.size === 0;

            if (isEmptyNode) {
              decorations.push(
                Decoration.widget(
                  parent.pos,
                  () => {
                    button.onclick = action(() => {
                      this.state.query = "";
                      this.state.trigger = null;
                      this.state.triggerPos = null;
                      this.state.open = true;
                    });
                    return button;
                  },
                  {
                    key: "block-trigger",
                  }
                )
              );
            }

            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
      new PlaceholderPlugin(({ doc, selection }) => {
        const { $from } = selection;
        const node = $from.parent;
        if (
          $from.depth !== 1 ||
          node.type.name !== "paragraph" ||
          $from.parentOffset !== node.content.size
        ) {
          return [];
        }

        if (!node.childCount && hasText(doc)) {
          return [
            PlaceholderPlugin.decoration(node, $from.before(), insertText),
          ];
        }

        if (
          node.content.size === 1 &&
          node.textContent === "/" &&
          node.firstChild?.marks.length === 0
        ) {
          return [
            PlaceholderPlugin.decoration(node, $from.before(), filterText),
          ];
        }

        return [];
      }),
    ];
  }

  private handleClose = action((insertNewLine: boolean) => {
    const { view } = this.editor;

    if (insertNewLine) {
      const transaction = view.state.tr.split(view.state.selection.to);
      view.dispatch(transaction);
      view.focus();
    }

    this.state.open = false;
  });

  widget = ({ rtl }: WidgetProps) => {
    const { props } = this.editor;

    return (
      <BlockMenu
        rtl={rtl}
        trigger={this.options.trigger}
        isActive={this.state.open}
        search={this.state.query}
        onClose={this.handleClose}
        uploadFile={props.uploadFile}
        onFileUploadStart={props.onFileUploadStart}
        onFileUploadStop={props.onFileUploadStop}
        embeds={props.embeds}
      />
    );
  };
}

/** Checks for text, including leaf text, without building the whole document string. */
function hasText(node: Node): boolean {
  if (node.isText) {
    return !!node.text;
  }
  if (node.isLeaf) {
    return !!node.type.spec.leafText?.(node);
  }
  return node.content.content.some(hasText);
}
