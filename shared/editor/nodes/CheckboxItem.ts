import type Token from "markdown-it/lib/token.mjs";
import type {
  NodeSpec,
  Node as ProsemirrorNode,
  NodeType,
} from "prosemirror-model";
import {
  splitListItem,
  sinkListItem,
  liftListItem,
} from "prosemirror-schema-list";
import { Plugin } from "prosemirror-state";
import { toggleCheckboxItems } from "../commands/toggleCheckboxItems";
import type { MarkdownSerializerState } from "../lib/markdown/serializer";
import checkboxRule from "../rules/checkboxes";
import { CheckboxItemView } from "./CheckboxItemView";
import Node from "./Node";

/**
 * Returns the checkbox input at the start of a list item, as used by task lists
 * on other sites, e.g. GitHub.
 *
 * @param dom the list item element.
 * @returns the leading checkbox input, or null if there is none.
 */
export function getLeadingCheckbox(dom: Element): HTMLInputElement | null {
  // The DOM global constructors are not available when parsing on the server.
  const input = dom.querySelector<HTMLInputElement>(
    ':scope > input[type="checkbox"]'
  );
  const first = Array.from(dom.childNodes).find(
    (child) => child.nodeName !== "#text" || !!child.textContent?.trim()
  );
  return input && input === first ? input : null;
}

export default class CheckboxItem extends Node {
  get name() {
    return "checkbox_item";
  }

  get schema(): NodeSpec {
    return {
      attrs: {
        checked: {
          default: false,
        },
      },
      content: "block+",
      defining: true,
      draggable: true,
      parseDOM: [
        {
          tag: `li[data-type="${this.name}"]`,
          getAttrs: (dom: HTMLLIElement) => ({
            checked: dom.className.includes("checked"),
          }),
        },
        {
          // Task lists from other sites, e.g. GitHub, use a checkbox input.
          tag: "li",
          context: "checkbox_list/",
          priority: 51,
          getAttrs: (dom: HTMLLIElement) => {
            const input = getLeadingCheckbox(dom);
            return input ? { checked: input.checked } : false;
          },
        },
      ],
      // Rendering and interaction are handled by CheckboxItemView; this spec is
      // only used for serialization (e.g. clipboard, HTML export).
      toDOM: (node) => [
        "li",
        {
          "data-type": this.name,
          class: node.attrs.checked ? "checked" : undefined,
        },
        [
          "span",
          { contentEditable: "false" },
          [
            "span",
            {
              class: "checkbox",
              role: "checkbox",
              "aria-checked": node.attrs.checked ? "true" : "false",
            },
          ],
        ],
        ["div", 0],
      ],
    };
  }

  get rulePlugins() {
    return [checkboxRule];
  }

  get plugins() {
    return [
      new Plugin({
        props: {
          nodeViews: {
            [this.name]: (node, view, getPos) =>
              new CheckboxItemView(node, view, getPos),
          },
        },
      }),
    ];
  }

  commands({ type }: { type: NodeType }) {
    return {
      indentCheckboxList: () => sinkListItem(type),
      outdentCheckboxList: () => liftListItem(type),
    };
  }

  keys({ type }: { type: NodeType }) {
    return {
      Enter: splitListItem(type, {
        checked: false,
      }),
      Tab: sinkListItem(type),
      "Mod-Enter": toggleCheckboxItems(type),
      "Shift-Tab": liftListItem(type),
      "Mod-]": sinkListItem(type),
      "Mod-[": liftListItem(type),
    };
  }

  toMarkdown(state: MarkdownSerializerState, node: ProsemirrorNode) {
    state.append(node.attrs.checked ? "[x] " : "[ ] ");
    if (state.inTable) {
      node.forEach((block, _, i) => {
        if (i > 0) {
          state.append(" ");
        }
        state.renderInline(block);
      });
      return;
    }
    state.renderContent(node);
  }

  parseMarkdown() {
    return {
      block: "checkbox_item",
      getAttrs: (tok: Token) => ({
        checked: tok.attrGet("checked") ? true : undefined,
      }),
    };
  }
}
