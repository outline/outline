import type { MarkSpec } from "prosemirror-model";
import Mark from "./Mark";
import {
  findMatchingPreset,
  textColorPresets,
  validateColorHex,
} from "@shared/utils/color";

export default class TextColor extends Mark {
  /** Preset text colors, each shown with a value that suits the theme. */
  static presetColors = textColorPresets;

  get name() {
    return "text_color";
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
          tag: "span[data-text-color]",
          getAttrs: (dom) => {
            const color = dom.getAttribute("data-text-color") || "";
            return validateColorHex(color) ? { color } : false;
          },
        },
        {
          tag: "span[style]",
          // A span can also have a background, which is parsed by another rule.
          consuming: false,
          getAttrs: (dom) => {
            // Any color that is not a preset is styling belonging to the source
            // document, such as black body text.
            const style = dom.style.color;
            const preset = style
              ? findMatchingPreset(TextColor.presetColors, style)
              : undefined;
            return preset ? { color: preset.hex } : false;
          },
        },
      ],
      toDOM: (node) => {
        // The color is written into a style attribute, so it must be validated.
        const color = validateColorHex(node.attrs.color ?? "")
          ? node.attrs.color
          : null;

        if (!color) {
          return ["span", {}];
        }

        // Presets read the theme value from a CSS variable, with the light value
        // as a fallback where the variables are not defined, such as exports.
        const preset = TextColor.presetColors.find((p) => p.hex === color);
        return [
          "span",
          {
            "data-text-color": color,
            style: `color: ${preset ? `var(${preset.variable}, ${preset.light})` : color}`,
          },
        ];
      },
    };
  }

  toMarkdown() {
    // Markdown has no syntax for text color, so the text is kept without it.
    return {
      open: "",
      close: "",
      mixable: true,
      expelEnclosingWhitespace: true,
    };
  }
}
