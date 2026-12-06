import { rgba } from "polished";
import type { MarkSpec, MarkType } from "prosemirror-model";
import { toggleMark } from "../commands/toggleMark";
import { markInputRuleForPattern } from "../lib/markInputRule";
import markRule from "../rules/mark";
import Mark from "./Mark";
import {
  findMatchingPreset,
  findPreset,
  highlightPresets,
  toHexColor,
  validateColorHex,
} from "@shared/utils/color";

/**
 * Whether an ancestor element already paints the same background, in which case
 * the element is inheriting the shading of a container – such as a table cell –
 * rather than highlighting text.
 */
function isInheritedBackground(dom: HTMLElement, color: string): boolean {
  const hex = toHexColor(color);
  if (!hex) {
    return false;
  }

  let parent = dom.parentElement;
  while (parent) {
    // Ancestors that paint nothing, such as a transparent background, are
    // skipped so that the closest painted background is the one compared.
    const background = parent.style?.backgroundColor;
    const parentHex = background ? toHexColor(background) : null;
    if (parentHex) {
      return parentHex === hex;
    }
    parent = parent.parentElement;
  }

  return false;
}

export default class Highlight extends Mark {
  /** The default opacity of the highlight */
  static opacity = 0.4;

  /** Preset colors available for highlighting, each with a value per theme */
  static presetColors = highlightPresets;

  /** The preset used for a highlight without a color, such as from Markdown */
  static defaultColor =
    highlightPresets.find((p) => p.value === "yellow") ?? highlightPresets[0];

  get name() {
    return "highlight";
  }

  get schema(): MarkSpec {
    return {
      attrs: {
        color: {
          default: null,
          validate: "string|null",
        },
      },
      parseDOM: [
        {
          tag: "mark",
          getAttrs: (dom) => {
            const color = dom.getAttribute("data-color") || "";
            const preset = findPreset(Highlight.presetColors, color);

            return {
              color: preset?.value ?? (validateColorHex(color) ? color : null),
            };
          },
        },
        {
          tag: "span[style]",
          // A span can also have a text color, which is parsed by another rule.
          consuming: false,
          getAttrs: (dom) => {
            const style = dom.style.backgroundColor;
            if (!style || isInheritedBackground(dom, style)) {
              return false;
            }
            // Any background that is not one of the highlight colors is styling
            // belonging to the source document, rather than a highlight.
            const preset = findMatchingPreset(Highlight.presetColors, style);
            return preset ? { color: preset.value } : false;
          },
        },
      ],
      toDOM: (node) => {
        const stored: string = node.attrs.color ?? "";
        const preset = findPreset(Highlight.presetColors, stored);

        // rgba() throws for a color it cannot parse, which would stop the
        // document rendering.
        const custom = !preset && validateColorHex(stored) ? stored : null;
        const shown = preset ?? Highlight.defaultColor;

        return [
          "mark",
          {
            "data-color": preset?.value ?? custom,
            style: `background-color: ${
              custom
                ? rgba(custom, Highlight.opacity)
                : `var(${shown.variable}, ${shown.light})`
            }`,
          },
        ];
      },
    };
  }

  inputRules({ type }: { type: MarkType }) {
    return [markInputRuleForPattern("==", type)];
  }

  keys({ type }: { type: MarkType }) {
    return {
      "Mod-Shift-h": toggleMark(type),
    };
  }

  get rulePlugins() {
    return [markRule({ delim: "==", mark: "highlight" })];
  }

  toMarkdown() {
    return {
      open: "==",
      close: "==",
      mixable: true,
      expelEnclosingWhitespace: true,
    };
  }

  parseMarkdown() {
    return { mark: "highlight" };
  }
}
